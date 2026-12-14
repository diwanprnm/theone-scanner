import { useEffect, useRef, useState } from 'react'
import { deleteDoc, getPage, getPages, listDocs, putDoc, putPage, storageEstimate } from '../lib/db'
import { renderThumb } from '../lib/render'
import { createBackup, importBackup } from '../lib/backup'
import { download } from '../lib/export'
import { formatSize } from '../lib/format'
import { useInstall } from '../lib/install'
import { useSheet } from '../lib/useSheet'
import CropMarks from './CropMarks'
import Icon from './Icon'
import type { Dokumen, Halaman } from '../lib/types'

interface Props {
  activeId: string | null
  onOpen: (id: string) => void
}

export default function Library({ activeId, onOpen }: Props) {
  const [docs, setDocs] = useState<Dokumen[] | null>(null)
  const [quota, setQuota] = useState<{ used: number; quota: number } | null>(null)
  const [msg, setMsg] = useState<string | null>(null)
  const [renaming, setRenaming] = useState<string | null>(null)
  const [draft, setDraft] = useState('')
  // Long press opens the row menu; the tap that ends it must not open the doc.
  const [menu, setMenu] = useState<Dokumen | null>(null)
  const [q, setQ] = useState('')
  // Undo window: the Dokumen is deleted at once, but its Halaman stay in memory
  // so the toast can put them back without a second IndexedDB read.
  const [undoDoc, setUndoDoc] = useState<Dokumen | null>(null)
  const undoData = useRef<{ pages: Halaman[]; timer: number } | null>(null)
  const pressTimer = useRef<number | null>(null)
  const longPressed = useRef(false)
  const importRef = useRef<HTMLInputElement>(null)
  const { canInstall, installed, install, hint } = useInstall()
  const menuRef = useSheet<HTMLDivElement>(!!menu, () => setMenu(null))

  const refresh = () => {
    listDocs().then(setDocs)
    storageEstimate().then(setQuota)
  }
  useEffect(refresh, [])

  // Search appears only once the list is long enough that scanning it hurts.
  const visible = (docs ?? []).filter((d) => !q.trim() || d.name.toLowerCase().includes(q.trim().toLowerCase()))

  const onBackup = async () => {
    const blob = await createBackup()
    download(blob, `theonescan-backup-${new Date().toISOString().slice(0, 10)}.zip`)
  }

  const onImport = async (file: File | undefined) => {
    if (!file) return
    try {
      const r = await importBackup(file)
      setMsg(`Dipulihkan: ${r.docs} dokumen, ${r.pages} halaman.`)
      refresh()
    } catch (e) {
      setMsg(e instanceof Error ? e.message : 'Impor gagal')
    }
  }

  const size = formatSize

  const startRename = (d: Dokumen) => {
    setDraft(d.name)
    setRenaming(d.id)
  }

  const endPress = () => {
    if (pressTimer.current !== null) window.clearTimeout(pressTimer.current)
    pressTimer.current = null
  }

  const startPress = (d: Dokumen) => {
    longPressed.current = false
    endPress()
    pressTimer.current = window.setTimeout(() => {
      longPressed.current = true
      setMenu(d)
    }, 450)
  }

  const removeDoc = async (d: Dokumen) => {
    setMenu(null)
    if (!confirm(`Hapus dokumen "${d.name}" beserta semua halamannya?`)) return
    // Keep the Halaman so Urungkan can restore the Dokumen without a re-import.
    const pages = await getPages(d)
    await deleteDoc(d.id)
    setUndoDoc(d)
    setMsg(null)
    undoData.current = {
      pages,
      timer: window.setTimeout(() => {
        setUndoDoc(null)
        undoData.current = null
      }, 8000),
    }
    refresh()
  }

  const undoRemove = async () => {
    const data = undoData.current
    if (!undoDoc || !data) return
    window.clearTimeout(data.timer)
    for (const p of data.pages) await putPage(p)
    await putDoc(undoDoc)
    undoData.current = null
    setUndoDoc(null)
    setMsg(`Dipulihkan: ${undoDoc.name}`)
    refresh()
  }

  const commitRename = async (d: Dokumen) => {
    setRenaming(null)
    const next = draft.trim().slice(0, 80)
    if (!next || next === d.name) return
    await putDoc({ ...d, name: next })
    refresh()
  }

  return (
    <div className="relative flex h-full flex-col">
      <CropMarks bottom="bottom-[96px]" />

      <header className="px-5 pt-5">
        <div className="flex items-center justify-between gap-3">
          <h1>
            <img src="/logo.png" alt="TheOneScan" className="block h-auto w-[183px]" />
          </h1>
          <nav className="flex items-center gap-3">
            <button onClick={onBackup} className="link-action gap-1">
              <Icon name="backup" size={11} />
              Backup
            </button>
            <button
              onClick={() => importRef.current?.click()}
              className="link-action gap-1"
            >
              <Icon name="import" size={11} />
              Impor
            </button>
            <input
              ref={importRef}
              type="file"
              accept="application/zip"
              className="hidden"
              onChange={(e) => {
                onImport(e.target.files?.[0])
                e.target.value = ''
              }}
            />
          </nav>
        </div>
      </header>

      <div className="mt-4 h-0.5 bg-ink" />

      <div className="grid grid-cols-3 px-5 py-3">
        <Readout value={docs ? String(docs.length).padStart(2, '0') : '—'} label="Dokumen" />
        <Readout
          value={quota ? size(quota.used) : '—'}
          label="Terpakai"
          className="border-l border-hair pl-3.5"
        />
        <Readout
          value={quota && quota.quota > 0 ? size(quota.quota - quota.used) : '—'}
          label="Sisa"
          className="border-l border-hair pl-3.5"
        />
      </div>
      <div className="h-0.5 bg-ink" />

      {undoDoc && (
        <div
          role="status"
          aria-live="polite"
          className="flex items-center justify-between border-b border-hair bg-plate px-5 py-2 text-[12px]"
        >
          <span className="min-w-0 truncate text-ink-2">Dihapus: {undoDoc.name}</span>
          <button
            onClick={() => void undoRemove()}
            className="link-action shrink-0 gap-1 border-process text-process"
          >
            <Icon name="reset" size={11} />
            Urungkan
          </button>
        </div>
      )}

      {msg && (
        <div className="flex items-center justify-between border-b border-hair px-5 py-2 text-[12px]">
          <span className="text-ink-2">{msg}</span>
          <button
            onClick={() => setMsg(null)}
            className="flex h-11 w-11 shrink-0 items-center justify-center -mr-2 text-ink-2"
            aria-label="Tutup pesan"
          >
            <Icon name="close" size={12} />
          </button>
        </div>
      )}

      {docs && docs.length > 6 && (
        <div className="border-b border-hair px-5">
          <label className="flex min-h-11 items-center">
            <input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Cari dokumen"
              aria-label="Cari dokumen"
              className="w-full bg-transparent text-[13px] outline-none placeholder:text-ink-2"
            />
          </label>
        </div>
      )}

      <main className="min-h-0 flex-1 overflow-y-auto">
        {docs === null ? (
          <p className="px-5 py-16 text-center text-[13px] text-ink-2">Memuat…</p>
        ) : docs.length === 0 ? (
          <p className="px-5 py-16 text-center text-[13px] text-ink-2">
            Belum ada dokumen. Mulai dari Scan baru.
          </p>
        ) : (
          <>
           {visible.length === 0 && (
            <p className="px-5 py-16 text-center text-[13px] text-ink-2">Tidak ada dokumen bernama “{q}”.</p>
           )}
           <ul>
            {visible.map((d, i) => (
              <li key={d.id}>
                {renaming === d.id ? (
                  <div className="flex items-center gap-3 border-b border-hair py-2.5 pr-4">
                    <span className="num w-11 shrink-0 border-l-[3px] border-process pr-3 text-right text-[11px] text-process">
                      {String(i + 1).padStart(2, '0')}
                    </span>
                    <DocThumb doc={d} />
                    <input
                      autoFocus
                      value={draft}
                      onChange={(e) => setDraft(e.target.value)}
                      onFocus={(e) => e.currentTarget.select()}
                      onBlur={() => void commitRename(d)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') void commitRename(d)
                        if (e.key === 'Escape') setRenaming(null)
                      }}
                      maxLength={80}
                      aria-label="Nama dokumen"
                      className="min-w-0 flex-1 border-b border-ink bg-transparent pb-0.5 text-[15px] font-medium outline-none"
                    />
                  </div>
                ) : (
                  <div className="flex items-center gap-3 border-b border-hair pr-4">
                    <button
                      onClick={() => {
                        // A long press already opened the menu; swallow the tap.
                        if (longPressed.current) {
                          longPressed.current = false
                          return
                        }
                        onOpen(d.id)
                      }}
                      onPointerDown={() => startPress(d)}
                      onPointerUp={endPress}
                      onPointerLeave={endPress}
                      onPointerCancel={endPress}
                      onContextMenu={(e) => {
                        e.preventDefault()
                        setMenu(d)
                      }}
                      className={`flex min-w-0 flex-1 items-center gap-3 py-2.5 pl-0 text-left ${
                        d.id === activeId ? 'bg-process-wash' : 'active:bg-plate'
                      }`}
                    >
                      {/* Record number: right-aligned in a fixed column so the digits form a spine. */}
                      <span
                        className={`num w-11 shrink-0 border-l-[3px] pr-3 text-right text-[11px] ${
                          d.id === activeId ? 'border-process text-process' : 'border-transparent text-ink-2'
                        }`}
                      >
                        {String((docs?.indexOf(d) ?? i) + 1).padStart(2, '0')}
                      </span>
                      <DocThumb doc={d} />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-[15px] font-medium">{d.name}</span>
                        <span className="num mt-0.5 block text-[10px] uppercase text-ink-2">
                          {d.pages.length === 0 ? 'Kosong' : `${String(d.pages.length).padStart(2, '0')} hal`} ·{' '}
                          {new Date(d.updatedAt).toLocaleString('id-ID', {
                            day: '2-digit',
                            month: 'short',
                            hour: '2-digit',
                            minute: '2-digit',
                          })}
                        </span>
                      </span>
                    </button>
                    <button
                      onClick={() => setMenu(d)}
                      aria-label={`Opsi ${d.name}`}
                      className="flex h-11 w-11 shrink-0 items-center justify-center -mr-3 text-ink-2 active:text-ink"
                    >
                      <Icon name="more" size={14} />
                    </button>
                  </div>
                )}
              </li>
            ))}
          </ul>
          </>
        )}
      </main>

      {/* Install is a one-time action a browser-tab user cannot reach otherwise.
          It sits in the flow, not floating: a fixed button covered the ⋯ of
          whichever row happened to be under it. Gone once installed. */}
      {!installed && (
        <div className="flex justify-center border-t border-hair px-5 py-1">
          <button
            onClick={() => void (canInstall ? install() : setMsg(hint))}
            className="link-action gap-1"
          >
            <Icon name="install" size={12} />
            Pasang aplikasi
          </button>
        </div>
      )}

      <button onClick={() => onOpen('new')} className="bar-action shrink-0 gap-2">
        <Icon name="scan" size={15} />
        Scan baru
      </button>

      {/* Row menu: the ⋯ button, a long press, or right click. Holds rename and delete. */}
      {menu && (
        <div className="fixed inset-0 z-30 flex items-end bg-ink/45" onClick={() => setMenu(null)}>
          <div
            ref={menuRef}
            role="dialog"
            aria-modal="true"
            aria-label={`Opsi ${menu.name}`}
            tabIndex={-1}
            className="w-full border-t-2 border-ink bg-paper pb-5 outline-none"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-baseline justify-between gap-3 border-l-[3px] border-process px-5 py-3">
              <span className="truncate text-[15px] font-medium">{menu.name}</span>
              <button
                onClick={() => setMenu(null)}
                aria-label="Tutup"
                className="flex h-11 w-11 shrink-0 items-center justify-center -mr-2 text-ink-2"
              >
                <Icon name="close" size={12} />
              </button>
            </div>
            <div className="h-0.5 bg-ink" />
            <div className="mt-4 space-y-2 px-5">
              <button
                onClick={() => {
                  startRename(menu)
                  setMenu(null)
                }}
                className="bar-action gap-2"
              >
                <Icon name="pencil" size={15} />
                Ubah nama
              </button>
              <button onClick={() => void removeDoc(menu)} className="bar-outline gap-2">
                <Icon name="trash" size={13} />
                Hapus dokumen
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

/** Sized so "10,0 GB" fits a third of a 320px screen; truncating a storage figure read as broken. */
function Readout({ value, label, className = '' }: { value: string; label: string; className?: string }) {
  return (
    <div className={`min-w-0 ${className}`}>
      <div className="num truncate whitespace-nowrap text-[17px] font-bold leading-none sm:text-[22px]">
        {value}
      </div>
      <div className="kicker mt-1">{label}</div>
    </div>
  )
}

/** First Halaman of a Dokumen, rendered small. Real content, not a grey placeholder.
 *  Thumbs are cached by the same key the strip uses, and only decoded once the row
 *  is on screen: the old code warped every Dokumen at full source size on open. */
const thumbCache = new Map<string, Promise<string>>()

function DocThumb({ doc }: { doc: Dokumen }) {
  const [url, setUrl] = useState<string | null>(null)
  const [seen, setSeen] = useState(false)
  const boxRef = useRef<HTMLSpanElement>(null)
  const first = doc.pages[0]

  useEffect(() => {
    const el = boxRef.current
    if (!el || !first) return
    if (typeof IntersectionObserver === 'undefined') {
      setSeen(true)
      return
    }
    const io = new IntersectionObserver(([e]) => {
      if (e.isIntersecting) {
        setSeen(true)
        io.disconnect()
      }
    })
    io.observe(el)
    return () => io.disconnect()
  }, [first])

  useEffect(() => {
    if (!first || !seen) return
    let dead = false
    void (async () => {
      const p = await getPage(first)
      if (!p || dead) return
      const key = `${p.id}|${JSON.stringify(p.crop)}|${p.filter}|${p.rotation}`
      let cached = thumbCache.get(key)
      if (!cached) {
        cached = renderThumb(p, 120).then((b) => URL.createObjectURL(b))
        thumbCache.set(key, cached)
      }
      const u = await cached.catch(() => null)
      if (u && !dead) setUrl(u)
    })()
    return () => {
      dead = true
    }
  }, [first, seen])

  // A Dokumen with no Halaman has nothing to show; an empty frame would read as
  // a broken image, so it states the absence instead. The row's meta line says
  // "Kosong", so the frame does not repeat a count.
  if (!first) {
    return (
      <span className="num flex h-[52px] w-[40px] shrink-0 items-center justify-center border border-hair text-[9px] text-ink-2">
        —
      </span>
    )
  }
  return (
    <span ref={boxRef} className="flex h-[52px] w-[40px] shrink-0 items-center justify-center border border-ink bg-paper">
      {url ? <img src={url} alt="" className="h-full w-full object-contain" /> : null}
    </span>
  )
}
