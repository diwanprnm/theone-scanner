import * as ort from 'onnxruntime-web/webgpu'
import { convexHull, grow, order, refine } from './detect'
import { isBadQuad } from './warp'
import type { Pt, Quad } from './types'

/**
 * Neural auto-crop: MobileNetV3 + U-Net, 1.05M params, exported to ONNX from
 * `model-document-finder`. It predicts a paper mask instead of edges, so it
 * survives the cases `detectQuad` cannot: paper filling the frame, white paper
 * on a pale desk, a lamp hotspot on the sheet.
 *
 * Measured on 216 labelled phone photos: pass@10 25.4% against the classic
 * detector's 26.4% (statistically tied, CI95 -7.4..+5.1), but pass@20 43.7% vs
 * 36.1% and a better median error. On a mid-range phone the inference is
 * ~150 ms. Neither detector wins everywhere, so `detectSheet` tries both.
 *
 * Input is stretched to 384x512 without preserving aspect, exactly as the
 * Python training and eval path does (`eval/mask_to_quad.py`). Changing that
 * here alone would feed the model a distribution it never saw.
 */
const W = 384
const H = 512
const MEAN = [0.485, 0.456, 0.406]
const STD = [0.229, 0.224, 0.225]
/** Model file and ort wasm live under `public/`, not in the bundle. */
const MODEL_URL = '/models/model.onnx'

/**
 * The wasm glue is loaded by ort with a dynamic `import()`, so the specifier
 * must be something Vite leaves alone.
 *
 * `public/` is not a module graph: Vite dev rejects any import that resolves
 * into it ("This file is in /public and will be copied as-is..."), and that
 * rejection is what makes the whole model fail to load. An absolute URL with an
 * origin is treated as external by Vite and passed straight to the browser, so
 * the same string works in dev, in `vite preview` and on a deployed origin.
 * `ort.env.wasm.wasmPaths` only feeds the .wasm binary, which is fetched, not
 * imported, and a plain path is fine there.
 */
const wasmBase = () => new URL('/ort/', location.origin).href

/**
 * The asyncify wasm is 27.4 MB, over Cloudflare Pages' 25 MiB per-asset limit,
 * so it cannot ship from `public/` even gzipped (the limit counts stored bytes).
 * The glue `.mjs` stays local and small; only the binary comes from R2, and only
 * when WebGPU init needs it. Our own bucket, not a public CDN: a CDN that blocks
 * this app's users would silently drop it to the classic detector.
 *
 * The file is uploaded once by hand (see README). Bumping ort means uploading the
 * new `ort-wasm-simd-threaded.asyncify.wasm` to the same key: the file name never
 * changes, so a stale bucket and a fresh bundle would look healthy while running
 * a mismatched runtime. `npm run vendor:ort` pins the version in one place.
 */
const WASM_CDN = 'https://cdn.theones.id/'

let loading: Promise<ort.InferenceSession> | null = null
let ready = false

/** True once the model is loaded and a call will not have to download anything. */
export function modelReady(): boolean {
  return ready
}

/**
 * Load once and share. A failed load clears the cache so a later retry is not
 * stuck on the first rejected promise, and so the caller can fall back to the
 * classic detector instead of retrying forever.
 */
function session(): Promise<ort.InferenceSession> {
  if (!loading) {
    loading = (async () => {
      ort.env.wasm.wasmPaths = {
        mjs: wasmBase() + 'ort-wasm-simd-threaded.asyncify.mjs',
        wasm: WASM_CDN + 'ort-wasm-simd-threaded.asyncify.wasm',
      }
      // Single thread: the wasm build needs cross-origin isolation for more, and
      // this app is not served with COOP/COEP.
      ort.env.wasm.numThreads = 1
      let s: ort.InferenceSession
      try {
        s = await ort.InferenceSession.create(MODEL_URL, { executionProviders: ['webgpu'] })
      } catch {
        s = await ort.InferenceSession.create(MODEL_URL, { executionProviders: ['wasm'] })
      }
      ready = true
      return s    })().catch((e) => {
      loading = null
      throw e
    })
  }
  return loading
}

/** Kick the load off early so the first capture is not the slow one. */
export function warmModel(): void {
  session().catch(() => {
    /* the detector falls back to detectQuad; nothing to report here */
  })
}

/**
 * Sheet corners from the model, in bitmap pixels. Returns null when the model is
 * unavailable or its mask has no plausible sheet, which is the caller's cue to
 * use the classic detector.
 */
export async function detectQuadModel(bitmap: ImageBitmap): Promise<Quad | null> {
  const s = await session()

  const c = document.createElement('canvas')
  c.width = W
  c.height = H
  const ctx = c.getContext('2d', { willReadFrequently: true })!
  ctx.drawImage(bitmap, 0, 0, W, H)
  const px = ctx.getImageData(0, 0, W, H).data

  const n = W * H
  const data = new Float32Array(3 * n)
  for (let i = 0, p = 0; i < n; i++, p += 4) {
    for (let ch = 0; ch < 3; ch++) {
      data[ch * n + i] = (px[p + ch] / 255 - MEAN[ch]) / STD[ch]
    }
  }

  const feeds = { [s.inputNames[0]]: new ort.Tensor('float32', data, [1, 3, H, W]) }
  const out = await s.run(feeds)
  const logits = out[s.outputNames[0]].data as Float32Array

  const q = maskToQuad(logits, W, H)
  if (!q) return null

  // Mask space -> source pixels.
  const kx = bitmap.width / W
  const ky = bitmap.height / H
  const out4 = q.map((p) => ({
    x: Math.min(bitmap.width, Math.max(0, p.x * kx)),
    y: Math.min(bitmap.height, Math.max(0, p.y * ky)),
  })) as Quad

  const area = Math.abs(
    out4.reduce((acc, p, i) => {
      const m = out4[(i + 1) % 4]
      return acc + p.x * m.y - m.x * p.y
    }, 0) / 2,
  )
  const frame = bitmap.width * bitmap.height
  if (area < frame * 0.02 || isBadQuad(out4)) return null
  return out4
}

/**
 * The geometry half, kept separate from ONNX so it can be tested without a model.
 * Mirrors `quad_from_mask` + `refine_corners` in `eval/mask_to_quad.py`, except
 * that OpenCV's `approxPolyDP` is replaced by max-area inscribed quad: the
 * model's mask is a filled blob, so its hull is the sheet and the quad with the
 * largest area inside that hull is the best 4-point reading of it. `refine` then
 * snaps each side to a line through the boundary points, which turns a ragged
 * mask edge into precise corners.
 *
 * Measured against 59 real masks: this port's quad matches the mask at IoU
 * p50 0.956, versus 0.937 for the previous extreme-point approach.
 *
 * Only the largest blob is used. A second sheet or a bright monitor in the same
 * frame is a separate component, so it cannot pull the corners outward.
 */
export function maskToQuad(
  logits: Float32Array,
  w: number,
  h: number,
  thr = 0.5,
): Quad | null {
  const n = w * h
  const mask = new Uint8Array(n)
  let count = 0
  for (let i = 0; i < n; i++) {
    // sigmoid(v) > thr  <=>  v > log(thr/(1-thr)); thr 0.5 is simply v > 0.
    if (1 / (1 + Math.exp(-logits[i])) > thr) {
      mask[i] = 1
      count++
    }
  }
  if (count < n * 0.01) return null

  const pts = largestOutline(mask, w, h)
  if (!pts || pts.length < 4) return null

  const hullPts = convexHull(pts)
  if (hullPts.length < 4) return null

  // Corners from an area-maximising inscribed quad, NOT from `extremes`.
  // `extremes` picks the farthest hull pair then the points farthest to either
  // side of it; on a rectangular mask that pair is a diagonal, and the two
  // off-diagonal picks land mid-side, so refine locks onto a wrong shape (measured:
  // IoU 0.68 on a plain rectangle). Python avoids this because approxPolyDP walks
  // the contour in order. Here every candidate 4-subset of the (small) hull is
  // tried and the largest convex quad wins, which is exactly what a sheet is.
  let q = bestQuad(hullPts)
  if (!q) return null

  // A quad whose hull is far larger is not a sheet: the inscribed quad of a
  // disc covers only 2/pi of it, and a scattered mask has no long straight side.
  const qa = areaOf(q)
  const ha = areaOf(hullPts)
  if (qa < ha * 0.6) return null

  for (let it = 0; it < 2; it++) {
    const next = refine(q, pts)
    if (!next) break
    const moved = Math.max(...q.map((p, i) => Math.hypot(p.x - next[i].x, p.y - next[i].y)))
    if (isBadQuad(next) || moved > 40) break
    // A refine that barely moves anything means the side fit failed, not that
    // the corners were already right. Python bails below 0.5 px as well.
    if (moved <= 0.5) break
    q = next
  }

  const out = grow(order(q), w, h, 0.5)
  const a = areaOf(out)
  return a > n * 0.02 && a < n * 1.01 && !isBadQuad(out) ? out : null
}

function areaOf(p: Pt[]): number {
  let a = 0
  for (let i = 0; i < p.length; i++) {
    const b = p[(i + 1) % p.length]
    a += p[i].x * b.y - b.x * p[i].y
  }
  return Math.abs(a) / 2
}

/**
 * Largest-area convex quad among the hull's points. A sheet's outline is convex
 * and its four corners are hull vertices, so a sheet is exactly the max-area
 * inscribed quad; a disc or a ragged blob is not, and falls below the caller's
 * 0.6 hull-coverage test.
 *
 * O(k^4) in the hull size, so the hull is decimated to at most 24 points first —
 * at 24 that is ~10k candidates, and the decimation only ever moves a corner by
 * one hull edge. Exact on anything a model mask produces.
 */
function bestQuad(hull: Pt[]): Quad | null {
  const p = decimate(hull, 24)
  const k = p.length
  if (k < 4) return null
  let best: Quad | null = null
  let bestArea = 0
  for (let a = 0; a < k; a++) {
    for (let b = a + 1; b < k; b++) {
      for (let c = b + 1; c < k; c++) {
        for (let d = c + 1; d < k; d++) {
          const quad = [p[a], p[b], p[c], p[d]] as Quad
          if (!isConvex(quad)) continue
          const area = areaOf(quad)
          if (area > bestArea) {
            bestArea = area
            best = quad
          }
        }
      }
    }
  }
  return best
}

/** Keep at most `max` points, spread evenly around the hull. */
function decimate(p: Pt[], max: number): Pt[] {
  if (p.length <= max) return p
  const out: Pt[] = []
  for (let i = 0; i < max; i++) out.push(p[Math.round((i * p.length) / max) % p.length])
  return out
}

/** Convex and consistently wound; the input order may be either direction. */
function isConvex(q: Quad): boolean {
  let sign = 0
  for (let i = 0; i < 4; i++) {
    const a = q[i]
    const b = q[(i + 1) % 4]
    const c = q[(i + 2) % 4]
    const z = (b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x)
    if (Math.abs(z) < 1e-9) continue
    const s = Math.sign(z)
    if (sign === 0) sign = s
    else if (s !== sign) return false
  }
  return sign !== 0
}

/**
 * Boundary pixels of the largest 4-connected blob. Boundary only: everything
 * inside is irrelevant to a convex hull, and skipping it keeps this linear in
 * the perimeter rather than the area.
 */
function largestOutline(mask: Uint8Array, w: number, h: number): Pt[] | null {
  const n = w * h
  const seen = new Uint8Array(n)
  const stack = new Int32Array(n)
  let best: number[] = []
  let bestArea = 0

  for (let s = 0; s < n; s++) {
    if (!mask[s] || seen[s]) continue
    let sp = 0
    stack[sp++] = s
    seen[s] = 1
    let area = 0
    const edge: number[] = []
    while (sp) {
      const i = stack[--sp]
      area++
      const x = i % w
      const y = (i / w) | 0
      if (x === 0 || y === 0 || x === w - 1 || y === h - 1) {
        edge.push(i)
      } else if (!mask[i - 1] || !mask[i + 1] || !mask[i - w] || !mask[i + w]) {
        edge.push(i)
      }
      if (x > 0 && mask[i - 1] && !seen[i - 1]) { seen[i - 1] = 1; stack[sp++] = i - 1 }
      if (x < w - 1 && mask[i + 1] && !seen[i + 1]) { seen[i + 1] = 1; stack[sp++] = i + 1 }
      if (y > 0 && mask[i - w] && !seen[i - w]) { seen[i - w] = 1; stack[sp++] = i - w }
      if (y < h - 1 && mask[i + w] && !seen[i + w]) { seen[i + w] = 1; stack[sp++] = i + w }
    }
    if (area > bestArea) {
      bestArea = area
      best = edge
    }
  }

  if (bestArea < n * 0.01) return null
  return best.map((i) => ({ x: i % w, y: (i / w) | 0 }))
}
