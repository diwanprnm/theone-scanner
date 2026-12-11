// Row ⋯ menu: visible affordance, delete-doc flow, and the last-page confirm copy.
export default async function run(page, ui) {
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
    const mk = () =>
      new Promise((res) => {
        const c = document.createElement('canvas')
        c.width = 600
        c.height = 800
        const x = c.getContext('2d')
        x.fillStyle = '#fff'
        x.fillRect(0, 0, 600, 800)
        x.fillStyle = '#111'
        x.fillRect(80, 120, 400, 10)
        c.toBlob((b) => res(b), 'image/jpeg', 0.9)
      })
    const put = (s, v) =>
      new Promise((res) => {
        const tx = db.transaction(s, 'readwrite')
        tx.objectStore(s).put(v)
        tx.oncomplete = () => res()
      })
    const crop = [
      { x: 0, y: 0 },
      { x: 600, y: 0 },
      { x: 600, y: 800 },
      { x: 0, y: 800 },
    ]
    const page = async (id) =>
      put('pages', { id, size: { w: 600, h: 800 }, src: await mk(), crop, filter: 'original', rotation: 0 })
    await page('rm-p1')
    await page('rm-p2')
    await page('rm-p3')
    await put('docs', { id: 'rm-doc', name: 'scan-hapus', createdAt: 1, updatedAt: Date.now(), pages: ['rm-p1', 'rm-p2'] })
    await put('docs', { id: 'rm-one', name: 'scan-tunggal', createdAt: 1, updatedAt: Date.now() - 5000, pages: ['rm-p3'] })
  })

  await page.reload()
  await page.waitForTimeout(1500)
  const out = {}
  out.moreButtons = await page.getByRole('button', { name: /^Opsi / }).count()
  out.listBefore = await page.locator('main').innerText()

  // Open the ⋯ menu for the two-page Dokumen.
  await page.getByRole('button', { name: 'Opsi scan-hapus' }).click()
  await page.waitForTimeout(400)
  out.menuText = await page.locator('.fixed.inset-0').innerText()
  await page.screenshot({ path: 'qa/15-row-menu.png' })

  page.once('dialog', (d) => d.accept())
  await page.getByRole('button', { name: 'Hapus dokumen' }).click()
  await page.waitForTimeout(1000)
  out.listAfterDelete = await page.locator('main').innerText()

  // Open the single-page Dokumen and read the delete confirmation copy.
  await page.getByText('scan-tunggal').click()
  await page.waitForTimeout(1800)
  page.once('dialog', (d) => {
    out.askText = d.message()
    d.dismiss()
  })
  await page.getByRole('button', { name: 'Hapus' }).first().click()
  await page.waitForTimeout(700)

  return out
}
