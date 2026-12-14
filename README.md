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
glue `.mjs` dilayani app sendiri dan hanya binary `.wasm` yang diambil dari
`cdn.jsdelivr.net` (versi dipin di `src/lib/detectModel.ts`). Tanpa jaringan ke CDN,
WebGPU gagal dan app jatuh ke detektor klasik.

Tidak ada: OCR, sinkron/backend, undo-redo, trash. PC/server tidak bisa share file lewat Web Share — fallback ke unduh.