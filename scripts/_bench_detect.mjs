// ../model-document-finder/tools/bench_detect.ts
import fs from "node:fs";
import path from "node:path";

// src/lib/warp.ts
function isBadQuad(q) {
  const area = Math.abs(
    q.reduce((acc, p, i) => {
      const n = q[(i + 1) % 4];
      return acc + p.x * n.y - n.x * p.y;
    }, 0) / 2
  );
  if (area < 400) return true;
  let sign = 0;
  for (let i = 0; i < 4; i++) {
    const a = q[i];
    const b = q[(i + 1) % 4];
    const c = q[(i + 2) % 4];
    const z = (b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x);
    if (Math.abs(z) < 1e-6) continue;
    if (sign === 0) sign = Math.sign(z);
    else if (Math.sign(z) !== sign) return true;
  }
  return false;
}

// src/lib/detect.ts
function quadFromLuma(luma, w, h) {
  const n = w * h;
  const px = blur(luma, w, h);
  const ok = (q) => q && sharp(q, px, w, h) >= 4 ? q : null;
  const bg = background(px, w, h);
  const sheet = new Uint8Array(n);
  let bgN = 0;
  for (let i = 0; i < n; i++) {
    if (bg[i]) bgN++;
    else sheet[i] = 1;
  }
  const frac = bgN / n;
  if (frac > 0.04 && frac < 0.92) {
    const q = ok(quadOf(largest(sheet, null, w, h), w, h));
    if (q) return q;
  }
  for (const c of edgeQuads(px, w, h)) if (ok(c)) return c;
  const hist = new Uint32Array(256);
  for (let i = 0; i < n; i++) hist[px[i]]++;
  const t = otsu(hist, n);
  const tl = Math.round(t * 0.72);
  const strict = new Uint8Array(n);
  const loose = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    if (px[i] > t) strict[i] = 1;
    if (px[i] > tl) loose[i] = 1;
  }
  return ok(quadOf(largest(loose, strict, w, h), w, h)) ?? ok(quadOf(largest(strict, null, w, h), w, h));
}
function sharp(q, f, w, h) {
  const jumps = [];
  for (let i = 0; i < 4; i++) {
    const a = q[i];
    const b = q[(i + 1) % 4];
    const L = Math.hypot(b.x - a.x, b.y - a.y) || 1;
    const nx = -(b.y - a.y) / L;
    const ny = (b.x - a.x) / L;
    for (let s = 1; s < 16; s++) {
      const t = s / 16;
      const cx = a.x + (b.x - a.x) * t;
      const cy = a.y + (b.y - a.y) * t;
      let prev = -1;
      let best = 0;
      for (let d = -5; d <= 5; d++) {
        const x = Math.round(cx + nx * d);
        const y = Math.round(cy + ny * d);
        if (x < 0 || y < 0 || x >= w || y >= h) {
          prev = -1;
          continue;
        }
        const v = f[y * w + x];
        if (prev >= 0) best = Math.max(best, Math.abs(v - prev));
        prev = v;
      }
      jumps.push(best);
    }
  }
  jumps.sort((x, y) => x - y);
  return jumps[jumps.length >> 1];
}
function edgeQuads(px, w, h) {
  const n = w * h;
  const f = blur(px, w, h);
  const mag = new Uint8Array(n);
  const hist = new Uint32Array(256);
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      const gx = f[i - w + 1] + 2 * f[i + 1] + f[i + w + 1] - f[i - w - 1] - 2 * f[i - 1] - f[i + w - 1];
      const gy = f[i + w - 1] + 2 * f[i + w] + f[i + w + 1] - f[i - w - 1] - 2 * f[i - w] - f[i - w + 1];
      const g = Math.min(255, Math.abs(gx) + Math.abs(gy) >> 2);
      mag[i] = g;
      hist[g]++;
    }
  }
  const strong = Math.max(24, percentileOf(hist, n, 0.9));
  const weak = Math.max(2, percentileOf(hist, (w - 2) * (h - 2), 0.99) * 0.15);
  const out = [quadFromEdges(mag, strong, w, h), quadFromEdges(mag, weak, w, h)];
  return out.filter((q) => !!q).sort((a, b) => areaOf(b) - areaOf(a));
}
function quadFromEdges(mag, cut, w, h) {
  const n = w * h;
  const pts = [];
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      if (mag[i] < cut) continue;
      if (mag[i] >= mag[i - 1] && mag[i] >= mag[i + 1] && mag[i] >= mag[i - w] && mag[i] >= mag[i + w])
        pts.push({ x, y });
    }
  }
  if (pts.length < 40 || pts.length > n * 0.2) return null;
  const hullPts = convexHull(pts);
  if (hullPts.length < 4) return null;
  let q = extremes(hullPts);
  if (!q) return null;
  const edge = (p) => p.x < 1.5 || p.y < 1.5 || p.x > w - 2.5 || p.y > h - 2.5;
  if (q.filter(edge).length >= 2) return null;
  for (let it = 0; it < 2; it++) {
    const next = refine(q, pts);
    if (!next || isBadQuad(next) || moved(q, next) > 6) break;
    q = next;
  }
  if (support(q, pts) < 0.4) return null;
  const out = grow(order(q), w, h, 0.5);
  const area = areaOf(out);
  if (!(area > n * 0.03 && area < n * 0.97)) return null;
  return out;
}
function support(q, pts) {
  let worst = 1;
  for (let i = 0; i < 4; i++) {
    const a = q[i];
    const b = q[(i + 1) % 4];
    const L = Math.hypot(b.x - a.x, b.y - a.y) || 1;
    const tol = Math.max(2, L * 0.03);
    const bins = new Uint8Array(20);
    for (const p of pts) {
      if (segDist(p, a, b) > tol) continue;
      const t = ((p.x - a.x) * (b.x - a.x) + (p.y - a.y) * (b.y - a.y)) / (L * L);
      if (t < 0 || t > 1) continue;
      bins[Math.min(19, t * 20 | 0)] = 1;
    }
    worst = Math.min(worst, bins.reduce((s, v) => s + v, 0) / 20);
  }
  return worst;
}
function percentileOf(hist, total, q) {
  const cut = Math.floor(total * q);
  let acc = 0;
  for (let v = 0; v < 256; v++) {
    acc += hist[v];
    if (acc >= cut) return v;
  }
  return 255;
}
function background(px, w, h) {
  const n = w * h;
  const bg = new Uint8Array(n);
  const stack = new Int32Array(n);
  let sp = 0;
  const push = (i) => {
    if (!bg[i]) {
      bg[i] = 1;
      stack[sp++] = i;
    }
  };
  for (let x = 0; x < w; x++) {
    push(x);
    push((h - 1) * w + x);
  }
  for (let y = 0; y < h; y++) {
    push(y * w);
    push(y * w + w - 1);
  }
  const T = 14;
  const step = (a, b) => Math.abs(px[a] - px[b]) <= T;
  while (sp) {
    const i = stack[--sp];
    const x = i % w;
    if (x > 1 && !bg[i - 1] && step(i, i - 2)) push(i - 1);
    if (x < w - 2 && !bg[i + 1] && step(i, i + 2)) push(i + 1);
    if (i >= 2 * w && !bg[i - w] && step(i, i - 2 * w)) push(i - w);
    if (i < n - 2 * w && !bg[i + w] && step(i, i + 2 * w)) push(i + w);
  }
  return bg;
}
function quadOf(comp, w, h) {
  const n = w * h;
  if (!comp || comp.area < n * 0.03 || comp.area > n * 0.97) return null;
  const hullPts = convexHull(comp.pts);
  if (hullPts.length < 4) return null;
  let q = extremes(hullPts);
  if (!q) return null;
  const edge = (p) => p.x < 1.5 || p.y < 1.5 || p.x > w - 2.5 || p.y > h - 2.5;
  if (q.filter(edge).length >= 3) return null;
  if (areaOf(q) < areaOf(hullPts) * 0.8) return null;
  for (let it = 0; it < 2; it++) {
    const next = refine(q, comp.pts);
    if (!next || isBadQuad(next) || moved(q, next) > 6) break;
    q = next;
  }
  return grow(order(q), w, h, 0.5);
}
function moved(a, b) {
  return Math.max(...a.map((p, i) => Math.hypot(p.x - b[i].x, p.y - b[i].y)));
}
function areaOf(p) {
  let a = 0;
  for (let i = 0; i < p.length; i++) {
    const b = p[(i + 1) % p.length];
    a += p[i].x * b.y - b.x * p[i].y;
  }
  return Math.abs(a) / 2;
}
function largest(mask, seeds, w, h) {
  const n = w * h;
  const label = new Int32Array(n).fill(-1);
  const stack = new Int32Array(n);
  const area = [];
  const hits = [];
  for (let s = 0; s < n; s++) {
    if (!mask[s] || label[s] >= 0) continue;
    const id = area.length;
    area.push(0);
    hits.push(0);
    let sp = 0;
    stack[sp++] = s;
    label[s] = id;
    while (sp) {
      const i = stack[--sp];
      area[id]++;
      if (seeds && seeds[i]) hits[id]++;
      const x = i % w;
      const y = i / w | 0;
      if (x > 0 && mask[i - 1] && label[i - 1] < 0) {
        label[i - 1] = id;
        stack[sp++] = i - 1;
      }
      if (x < w - 1 && mask[i + 1] && label[i + 1] < 0) {
        label[i + 1] = id;
        stack[sp++] = i + 1;
      }
      if (y > 0 && mask[i - w] && label[i - w] < 0) {
        label[i - w] = id;
        stack[sp++] = i - w;
      }
      if (y < h - 1 && mask[i + w] && label[i + w] < 0) {
        label[i + w] = id;
        stack[sp++] = i + w;
      }
    }
  }
  let best = -1;
  let bestArea = 0;
  for (let id = 0; id < area.length; id++) {
    if (seeds && hits[id] < Math.max(20, area[id] * 0.02)) continue;
    if (area[id] > bestArea) {
      bestArea = area[id];
      best = id;
    }
  }
  if (best < 0) return null;
  const pts = [];
  for (let i = 0; i < n; i++) {
    if (label[i] !== best) continue;
    const x = i % w;
    const y = i / w | 0;
    if (x === 0 || y === 0 || x === w - 1 || y === h - 1 || !mask[i - 1] || !mask[i + 1] || !mask[i - w] || !mask[i + w])
      pts.push({ x, y });
  }
  return { area: bestArea, pts };
}
function convexHull(pts) {
  if (pts.length < 3) return pts;
  const p = [...pts].sort((a, b) => a.x - b.x || a.y - b.y);
  const cross = (o, a, b) => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
  const lower = [];
  for (const q of p) {
    while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], q) <= 0) lower.pop();
    lower.push(q);
  }
  const upper = [];
  for (let i = p.length - 1; i >= 0; i--) {
    const q = p[i];
    while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], q) <= 0) upper.pop();
    upper.push(q);
  }
  lower.pop();
  upper.pop();
  return lower.concat(upper);
}
function extremes(hull) {
  let a = hull[0];
  let b = hull[0];
  let best = -1;
  for (let i = 0; i < hull.length; i++) {
    for (let j = i + 1; j < hull.length; j++) {
      const d = Math.hypot(hull[i].x - hull[j].x, hull[i].y - hull[j].y);
      if (d > best) {
        best = d;
        a = hull[i];
        b = hull[j];
      }
    }
  }
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  let hi = hull[0];
  let lo = hull[0];
  let maxD = -Infinity;
  let minD = Infinity;
  for (const p of hull) {
    const d = dx * (p.y - a.y) - dy * (p.x - a.x);
    if (d > maxD) [maxD, hi] = [d, p];
    if (d < minD) [minD, lo] = [d, p];
  }
  const q = [a, hi, b, lo];
  return new Set(q.map((p) => `${p.x},${p.y}`)).size === 4 ? q : null;
}
function order(q) {
  const cx = q.reduce((a, p2) => a + p2.x, 0) / 4;
  const cy = q.reduce((a, p2) => a + p2.y, 0) / 4;
  let p = [...q].sort((a, b) => Math.atan2(a.y - cy, a.x - cx) - Math.atan2(b.y - cy, b.x - cx));
  const area = p.reduce((acc, a, i) => {
    const b = p[(i + 1) % 4];
    return acc + a.x * b.y - b.x * a.y;
  }, 0);
  if (area < 0) p = [p[0], p[3], p[2], p[1]];
  let s = 0;
  for (let i = 1; i < 4; i++) if (p[i].x + p[i].y < p[s].x + p[s].y) s = i;
  return [...p.slice(s), ...p.slice(0, s)];
}
function refine(q, pts) {
  const meanSide = q.reduce((a, p, i) => a + Math.hypot(p.x - q[(i + 1) % 4].x, p.y - q[(i + 1) % 4].y), 0) / 4;
  const tol = Math.max(2, meanSide * 0.04);
  const lines = [];
  for (let i = 0; i < 4; i++) {
    const a = q[i];
    const b = q[(i + 1) % 4];
    const near = pts.filter((p) => segDist(p, a, b) < tol);
    const l = fitLine(near);
    if (!l) return null;
    lines.push(l);
  }
  const out = [];
  for (let i = 0; i < 4; i++) {
    const p = isect(lines[(i + 3) % 4], lines[i]);
    if (!p) return null;
    out.push(p);
  }
  return out;
}
function fitLine(pts) {
  const n = pts.length;
  if (n < 6) return null;
  let mx = 0;
  let my = 0;
  for (const p of pts) {
    mx += p.x;
    my += p.y;
  }
  mx /= n;
  my /= n;
  let sxx = 0;
  let syy = 0;
  let sxy = 0;
  for (const p of pts) {
    const dx = p.x - mx;
    const dy = p.y - my;
    sxx += dx * dx;
    syy += dy * dy;
    sxy += dx * dy;
  }
  sxx /= n;
  syy /= n;
  sxy /= n;
  const tr = sxx + syy;
  const det = sxx * syy - sxy * sxy;
  const disc = Math.sqrt(Math.max(0, tr * tr / 4 - det));
  const l1 = tr / 2 + disc;
  const l2 = tr / 2 - disc;
  if (l1 < 1e-6 || l2 > l1 / 4) return null;
  const th = 0.5 * Math.atan2(2 * sxy, sxx - syy);
  return { x: mx, y: my, dx: Math.cos(th), dy: Math.sin(th) };
}
function isect(a, b) {
  const den = a.dx * b.dy - a.dy * b.dx;
  if (Math.abs(den) < 1e-6) return null;
  const t = ((b.x - a.x) * b.dy - (b.y - a.y) * b.dx) / den;
  return { x: a.x + a.dx * t, y: a.y + a.dy * t };
}
function segDist(p, a, b) {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const L = dx * dx + dy * dy;
  const t = L ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / L)) : 0;
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}
function blur(luma, w, h) {
  const out = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    const y0 = y > 0 ? y - 1 : 0;
    const y1 = y < h - 1 ? y + 1 : h - 1;
    for (let x = 0; x < w; x++) {
      const x0 = x > 0 ? x - 1 : 0;
      const x1 = x < w - 1 ? x + 1 : w - 1;
      const s = luma[y0 * w + x0] + luma[y0 * w + x] + luma[y0 * w + x1] + luma[y * w + x0] + luma[y * w + x] + luma[y * w + x1] + luma[y1 * w + x0] + luma[y1 * w + x] + luma[y1 * w + x1];
      out[y * w + x] = s / 9 | 0;
    }
  }
  return out;
}
function otsu(hist, total) {
  let sum = 0;
  for (let i = 0; i < 256; i++) sum += i * hist[i];
  let sumB = 0;
  let wB = 0;
  let best = 0;
  let bestVar = -1;
  for (let i = 0; i < 256; i++) {
    wB += hist[i];
    if (!wB) continue;
    const wF = total - wB;
    if (!wF) break;
    sumB += i * hist[i];
    const mB = sumB / wB;
    const mF = (sum - sumB) / wF;
    const v = wB * wF * (mB - mF) * (mB - mF);
    if (v > bestVar) {
      bestVar = v;
      best = i;
    }
  }
  return best;
}
function grow(q, w, h, pct2) {
  const cx = (q[0].x + q[1].x + q[2].x + q[3].x) / 4;
  const cy = (q[0].y + q[1].y + q[2].y + q[3].y) / 4;
  const f = 1 + pct2 / 100;
  return q.map((p) => ({
    x: Math.min(w - 1, Math.max(0, cx + (p.x - cx) * f)),
    y: Math.min(h - 1, Math.max(0, cy + (p.y - cy) * f))
  }));
}

// ../model-document-finder/tools/bench_detect.ts
var SRC = "D:/data/real";
var WORK = 480;
function readGray(file) {
  const buf = fs.readFileSync(file);
  const w = buf.readUInt32LE(0);
  const h = buf.readUInt32LE(4);
  return { data: new Uint8Array(buf.buffer, buf.byteOffset + 8, w * h), w, h };
}
var rows = fs.readFileSync(path.join(SRC, "quads.jsonl"), "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l));
var asQuad = (q) => q.map(([x, y]) => ({ x, y }));
var diag = (w, h) => Math.hypot(w, h);
function cornerError(pred, gt, w, h) {
  const variants = [];
  for (const rev of [false, true]) {
    const base = rev ? [...gt].reverse() : gt;
    for (let k = 0; k < 4; k++) {
      variants.push([...base.slice(k), ...base.slice(0, k)]);
    }
  }
  let best = Infinity;
  for (const v of variants) {
    let s = 0;
    for (let i = 0; i < 4; i++) s += Math.hypot(pred[i].x - v[i].x, pred[i].y - v[i].y);
    best = Math.min(best, s / 4);
  }
  return best / diag(w, h) * 1e3;
}
var errs = [];
var nulls = 0;
for (const r of rows) {
  const grayFile = path.join(SRC, r.file + ".gray");
  if (!fs.existsSync(grayFile)) continue;
  const { data, w, h } = readGray(grayFile);
  const q = quadFromLuma(data, w, h);
  if (!q) {
    nulls++;
    continue;
  }
  const sx = r.w / w;
  const sy = r.h / h;
  const scaled = q.map((p) => ({ x: p.x * sx, y: p.y * sy }));
  errs.push(cornerError(scaled, asQuad(r.quad), r.w, r.h));
}
errs.sort((a, b) => a - b);
var pct = (t) => (100 * errs.filter((e) => e <= t).length / rows.length).toFixed(1);
console.log(`detect.ts (quadFromLuma, kerja ${WORK}px) \u2014 ${rows.length} foto`);
console.log(`  null_rate ${(100 * nulls / rows.length).toFixed(1)}%`);
console.log(`  err_p50   ${errs[Math.floor(errs.length / 2)].toFixed(1)}`);
console.log(`  pass@5    ${pct(5)}%   pass@10 ${pct(10)}%   pass@20 ${pct(20)}%`);
