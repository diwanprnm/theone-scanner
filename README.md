# Theonescan

Pemindai dokumen PWA: kamera/unggah → potong perspektif → filter → ekspor PDF/JPEG/PNG atau bagikan ke WhatsApp. Tanpa backend; data di IndexedDB device. Lihat `GLOSSARY.md` dan `docs/adr/`.

```bash
npm install
npm run vendor:ort   # unduh runtime ort ke public/ort/ (27 MB, sekali)
npm run dev          # http://localhost:5173
npm run build        # dist/ -> Cloudflare Pages
npm run check        # self-check homografi + urutan halaman
```

**Aset model tidak di-commit** (`public/models/`, `public/ort/` di `.gitignore`) —
32 MB yang bisa dibuat ulang. Setelah clone:

```bash
npm run vendor:ort
cp ../model-document-finder/export/model.onnx public/models/model.onnx
```

`predev` belum mengotomatiskan ini karena `vendor:ort` butuh jaringan; kalau aset
hilang, app tetap jalan tapi auto-crop memakai `detectQuad` klasik saja.

Deploy: Cloudflare Pages, build command `npm run build`, output `dist`.
Karena aset tidak ada di git, pipeline deploy harus menjalankan `npm run vendor:ort`
dan menyalin `model.onnx` sebelum build.

Tidak ada: OCR, sinkron/backend, undo-redo, trash. PC/server tidak bisa share file lewat Web Share — fallback ke unduh.