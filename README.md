# Theonescan

Pemindai dokumen PWA: kamera/unggah → potong perspektif → filter → ekspor PDF/JPEG/PNG atau bagikan ke WhatsApp. Tanpa backend; data di IndexedDB device. Lihat `GLOSSARY.md` dan `docs/adr/`.

```bash
npm install
npm run dev          # http://localhost:5173
npm run build        # vendor:ort + tsc + vite -> dist/ -> Cloudflare Pages
npm run check        # self-check homografi + urutan halaman
```

`npm run build` menjalankan `vendor:ort` dulu, jadi tak ada langkah manual setelah
clone. Model (`public/models/model.onnx`, 4 MB) di-commit karena Cloudflare tidak
bisa mencapai repo model; wasm ort (27 MB) tidak, dan `public/ort/` di `.gitignore`.
Kalau aset ort hilang, app tetap jalan tapi auto-crop memakai `detectQuad` klasik saja.

Deploy: Cloudflare Pages, build command `npm run build`, output `dist`.
Wasm ort `asyncify` (27.4 MB) melewati batas 25 MiB per-asset Cloudflare, jadi
glue `.mjs` dilayani app sendiri dan hanya binary `.wasm` yang diambil dari bucket
R2 `cdn.theones.id` (lihat `WASM_CDN` di `src/lib/detectModel.ts`). Tanpa jaringan
ke sana, WebGPU gagal dan app jatuh ke detektor klasik.

### Bucket R2 — langkah manual

File wasm tidak ikut build; ia tinggal di R2 dan diunggah sekali per versi ort.

1. Bucket `theonescan-assets`, file `ort-wasm-simd-threaded.asyncify.wasm`
   (28.747.738 byte), Content-Type `application/wasm`, Cache-Control
   `public, max-age=31536000, immutable`.
2. Custom domain `cdn.theones.id` di bucket itu.
3. CORS policy (dashboard R2 memakai skema S3, bukan skema wrangler):

```json
[{ "AllowedOrigins": ["*"], "AllowedMethods": ["GET", "HEAD"],
   "AllowedHeaders": ["*"], "ExposeHeaders": ["Content-Length", "Content-Type"],
   "MaxAgeSeconds": 86400 }]
```

Verifikasi sebelum rilis:

```powershell
curl.exe -sI "https://cdn.theones.id/ort-wasm-simd-threaded.asyncify.wasm"
```

Harus `200`, `application/wasm`, `content-length: 28747738`,
`access-control-allow-origin: *`. Halaman `/model-bench.html` memakai URL yang
sama, jadi membukanya di HP adalah cara melihat provider mana yang terpakai.

Tidak ada: OCR, sinkron/backend, undo-redo, trash. PC/server tidak bisa share file lewat Web Share — fallback ke unduh.