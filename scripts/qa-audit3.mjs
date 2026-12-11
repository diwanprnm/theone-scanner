// Verify the second round of fixes: tap targets, single Hapus, crop cancel
// guard, export copy, and no empty-state flash.
export default async function run(page, ui) {
  const errs = []
  page.on('pageerror', (e) => errs.push(String(e)))
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('http://localhost:5174/')
  await page.waitForTimeout(1000)

  await page.evaluate(async () => {
    const open = () =>
      new Promise((res, rej) => {
        const r = indexedDB.open('theonescan', 1)
        r.onupgradeneeded = () => {
          const d = r.result
          d.createObjectStore('docs', { keyPath: 'id' })
          d.createObjectStore('pages', { keyPath: 'id' })
        }
        r.onsuccess = () => res(r.result)
        r.onerror = () => rej(r.error)
      })
    const db = await open()
    const crop = [
      { x: 0, y: 0 },
      { x: 1240, y: 0 },
      { x: 1240, y: 1754 },
      { x: 0, y: 1754 },
    ]
    const put = (s, v) =>
      new Promise((res) => {
        const tx = db.transaction(s, 'readwrite')
        tx.objectStore(s).put(v)
        tx.oncomplete = () => res()
      })
    const pa = await fetch('/logo.png').then((r) => r.blob())
    await put('pages', { id: 'v-p1', size: { w: 1240, h: 1754 }, src: pa, crop, filter: 'original', rotation: 0 })
    await put('docs', { id: 'v-doc', name: 'Surat Perjanjian Kerjasama', createdAt: 1, updatedAt: Date.now(), pages: ['v-p1'] })
  })

  await page.reload()

  // Empty-state flash: watch the first 20 frames with data present.
  const frames = await page.evaluate(async () => {
    const seen = []
    for (let i = 0; i < 20; i++) {
      seen.push(document.body.innerText.includes('Belum ada dokumen'))
      await new Promise((r) => requestAnimationFrame(r))
    }
    return seen
  })
  await page.waitForTimeout(1500)

  const measure = () =>
    page.evaluate(() => {
      const out = []
      for (const el of document.querySelectorAll('button, a[href]')) {
        const r = el.getBoundingClientRect()
        if (!r.width || !r.height) continue
        out.push({
          label: (el.getAttribute('aria-label') || el.innerText || el.id).trim().slice(0, 30),
          w: Math.round(r.width),
          h: Math.round(r.height),
        })
      }
      return out
    })

  const lib = await measure()
  await page.screenshot({ path: 'qa/25-library.png' })

  await page.getByText('Surat Perjanjian Kerjasama').first().click()
  await page.waitForTimeout(1800)
  const ed = await measure()
  const hapusCount = await page.getByRole('button', { name: 'Hapus', exact: true }).count()
  await page.screenshot({ path: 'qa/26-editor.png' })

  // Crop: drag a corner, then Batal must ask first.
  await page.getByRole('button', { name: 'Potong', exact: true }).click()
  await page.waitForTimeout(1200)
  const box = await page.locator('canvas').first().boundingBox()
  await page.mouse.move(box.x + 25, box.y + 25)
  await page.mouse.down()
  await page.mouse.move(box.x + 70, box.y + 70, { steps: 8 })
  await page.mouse.up()
  await page.waitForTimeout(300)

  let cancelDialog = null
  page.once('dialog', (d) => {
    cancelDialog = d.message()
    d.dismiss() // stay in crop
  })
  await page.getByRole('button', { name: 'Batal' }).click()
  await page.waitForTimeout(500)
  const stayedAfterDismiss = (await page.getByRole('button', { name: 'Simpan' }).count()) > 0

  page.once('dialog', (d) => d.accept())
  await page.getByRole('button', { name: 'Batal' }).click()
  await page.waitForTimeout(800)
  const leftAfterAccept = (await page.getByRole('button', { name: 'Simpan' }).count()) === 0

  // No change + Batal: no dialog.
  await page.getByRole('button', { name: 'Potong', exact: true }).click()
  await page.waitForTimeout(1000)
  let cleanDialog = null
  page.once('dialog', (d) => {
    cleanDialog = d.message()
    d.dismiss()
  })
  await page.getByRole('button', { name: 'Batal' }).click()
  await page.waitForTimeout(700)

  // Export sheet copy.
  await page.getByRole('button', { name: /^Ekspor$/i }).click()
  await page.waitForTimeout(800)
  await page.screenshot({ path: 'qa/27-export.png' })
  const exportText = await page.locator('.fixed.inset-0').innerText()

  const smalls = (list) => list.filter((b) => b.h < 44 || b.w < 44).map((b) => `${b.label} ${b.w}x${b.h}`)

  return {
    emptyFlashFrames: frames.filter(Boolean).length,
    libSmall: smalls(lib),
    edSmall: smalls(ed),
    hapusCount,
    cancelDialog,
    stayedAfterDismiss,
    leftAfterAccept,
    cleanDialog,
    exportText,
    errs,
  }
}
