import { mkdir, readdir, rm, stat, writeFile } from 'node:fs/promises'
import path from 'node:path'

/**
 * Copy the ONNX model and the ort wasm runtime into `public/`, so the app serves
 * them itself instead of reaching a CDN. Pinned versions live here and nowhere
 * else; bumping ort means re-running this.
 *
 * Vendored rather than imported from `node_modules` because Vite only serves what
 * `public/` or the bundle references, and the wasm is loaded at runtime by URL.
 *
 * The file names matter and are NOT guessable: `ort.webgpu.min.mjs` does not ask
 * for the `jsep` build, it asks for `asyncify`. Getting this wrong is silent —
 * the server answers a missing path with index.html, and the browser rejects it
 * as a module with MIME type "text/html". Check with:
 *   grep -o 'ort-wasm[a-z0-9.-]*' node_modules/onnxruntime-web/dist/ort.webgpu.min.mjs
 */
const ORT_VERSION = '1.31.1'
const BASE = `https://cdn.jsdelivr.net/npm/onnxruntime-web@${ORT_VERSION}/dist/`
const FILES = [
  // The glue module itself, so model-bench.html can import it from the app's own
  // origin. The app's bundle imports ort from node_modules instead, but the
  // standalone bench page has no bundler.
  'ort.webgpu.min.mjs',
  // Exactly what ort.webgpu.min.mjs requests at runtime. It is also the only
  // build carrying the WebGPU backend, so this single pair covers both paths.
  'ort-wasm-simd-threaded.asyncify.mjs',
  // NOT the .wasm: 27.4 MB, over Cloudflare Pages' 25 MiB per-asset limit. It is
  // fetched from the CDN by src/lib/detectModel.ts (see WASM_CDN there). Vendoring
  // it here would make the build look healthy and the deploy fail on upload.
]

const root = path.resolve(import.meta.dirname, '..')
const out = path.join(root, 'public', 'ort')

async function get(name: string): Promise<Buffer> {
  const res = await fetch(BASE + name)
  if (!res.ok) throw new Error(`${name}: HTTP ${res.status}`)
  return Buffer.from(await res.arrayBuffer())
}

async function main() {
  await mkdir(out, { recursive: true })
  // Hapus build lama: nama yang salah pernah tersimpan di sini dan tidak
  // berbahaya, tapi 42 MB mati di dist/ membuat build lambat dan menyesatkan.
  for (const old of await readdir(out)) {
    await rm(path.join(out, old), { force: true })
  }
  for (const f of FILES) {
    const dest = path.join(out, f)
    const buf = await get(f)
    await writeFile(dest, buf)
    const mb = (buf.length / 1024 / 1024).toFixed(1)
    console.log(`${f.padEnd(36)} ${mb} MB`)
  }

  const model = path.join(root, '..', 'model-document-finder', 'export', 'model.onnx')
  const mdst = path.join(root, 'public', 'models', 'model.onnx')
  try {
    const s = await stat(model)
    console.log(`\nmodel sudah ada: public/models/model.onnx (${(s.size / 1024 / 1024).toFixed(1)} MB)`)
  } catch {
    console.log(`\nPERINGATAN: ${model} tidak ada. Jalankan tools/export_onnx.py dulu.`)
  }

  const total = (await readdir(out)).length
  console.log(`${total} file ort di public/ort/`)
}

main().catch((e) => {
  console.error(e.message)
  process.exit(1)
})
