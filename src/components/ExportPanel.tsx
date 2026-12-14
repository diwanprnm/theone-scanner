import { useMemo, useRef, useState } from 'react'
import { buildImages, buildPdf, defaultName, download, ExportCancelled } from '../lib/export'
import { formatSize } from '../lib/format'
import { canShare, shareFiles } from '../lib/share'
import { useSheet } from '../lib/useSheet'
import Icon from './Icon'
import type { Halaman } from '../lib/types'

type Format = 'pdf' | 'jpeg' | 'png'

interface Props {
  pages: Halaman[]
  /** Dokumen name, so renaming in the editor carries into the export filename. */
  suggested: string
  /** Renaming here renames the Dokumen too, not just the exported file. */
  onRename: (name: string) => void
  onClose: () => void
}

/** Export sheet: name, format, then Bagikan (WA etc.) or Unduh. */
export default function ExportPanel({ pages, suggested, onRename, onClose }: Props) {
  const [name, setName] = useState(suggested || defaultName())
  const [format, setFormat] = useState<Format>('pdf')
  const [busy, setBusy] = useState(false)
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null)
  const [err, setErr] = useState<string | null>(null)
  // A ref, not state: the render loop reads it between Halaman without re-rendering.
  const cancelRef = useRef(false)

  // Estimate from the stored sources: close enough to warn about a big export.
  const est = useMemo(() => {
    const bytes = pages.reduce((n, p) => n + p.src.size, 0)
    const scaled = format === 'pdf' ? bytes * 0.9 : format === 'jpeg' ? bytes * 0.55 : bytes * 2.4
    return formatSize(Math.max(scaled, 1024))
  }, [pages, format])

  const ext = format === 'png' ? '.PNG' : format === 'jpeg' ? '.JPG' : '.PDF'

  // Blur and every export path persist the name, so the Dokumen keeps it.
  const commit = () => {
    const next = name.trim().slice(0, 80)
    if (next && next !== suggested) onRename(next)
  }

  const make = async (): Promise<{ files: File[]; filename: string }> => {
    commit()
    const safe = name.trim() || defaultName()
    const opts = {
      onProgress: (done: number, total: number) => setProgress({ done, total }),
      cancelled: () => cancelRef.current,
    }
    if (format === 'pdf') {
      const blob = await buildPdf(pages, safe, opts)
      return { files: [new File([blob], `${safe}.pdf`, { type: 'application/pdf' })], filename: `${safe}.pdf` }
    }
    const type = format === 'png' ? 'image/png' : 'image/jpeg'
    const files = await buildImages(pages, type, safe, opts)
    return { files, filename: files.length === 1 ? files[0].name : safe }
  }

  const run = async (mode: 'share' | 'download') => {
    cancelRef.current = false
    setBusy(true)
    setProgress({ done: 0, total: pages.length })
    setErr(null)
    try {
      const { files, filename } = await make()
      if (mode === 'share' && (await shareFiles(files, filename))) {
        onClose()
        return
      }
      if (files.length === 1) download(files[0], filename)
      else for (const f of files) download(f, f.name)
      onClose()
    } catch (e) {
      // Cancelling is not an error: say it happened and leave the sheet usable.
      if (e instanceof ExportCancelled) setErr('Ekspor dibatalkan.')
      else setErr(e instanceof Error ? e.message : 'Ekspor gagal')
    } finally {
      setBusy(false)
      setProgress(null)
    }
  }

  const shareable = canShare([new File([], 'a.pdf', { type: 'application/pdf' })])
  // While a render is running, Escape and a backdrop tap cancel the render
  // instead of closing the sheet over a download the user cannot see.
  const requestClose = () => {
    if (busy) {
      cancelRef.current = true
      return
    }
    onClose()
  }
  const panelRef = useSheet<HTMLDivElement>(true, requestClose)

  return (
    <div className="fixed inset-0 z-20 flex items-end bg-ink/45" onClick={requestClose}>
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-label="Ekspor"
        tabIndex={-1}
        className="max-h-full w-full overflow-y-auto border-t-2 border-ink bg-paper pb-5 outline-none short:pb-2"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-baseline justify-between gap-3 border-l-[3px] border-process px-5 py-3 short:py-2">
          <h2 className="display text-[22px]">Ekspor</h2>
          <span className="num text-[11px] text-ink-2">
            {String(pages.length).padStart(2, '0')} halaman
          </span>
        </div>
        <div className="h-0.5 bg-ink" />

        {/* Readout, not a list of labels: A4 and the size cannot be changed, so the
            format picker below is the only control that needs a figure. */}
        <div className="grid grid-cols-2 px-5 py-3 short:py-2">
          <Readout value="A4" label="Ukuran" />
          <Readout value={est} label="Perkiraan" className="border-l border-hair pl-3.5" />
        </div>
        <div className="h-0.5 bg-ink" />

        <div className="px-5 pt-3 short:pt-2">
          <label htmlFor="export-name" className="kicker block">
            Nama file
          </label>
          {/* The whole ruled row is the field: a 44px target, not the 23px the
              text itself measures. A second label is valid HTML and saves the JS. */}
          <label
            htmlFor="export-name"
            className="mt-1 flex min-h-11 items-center gap-2 border-b border-ink pb-1"
          >
            <input
              id="export-name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              onBlur={commit}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  commit()
                  e.currentTarget.blur()
                }
              }}
              maxLength={80}
              className="min-w-0 flex-1 bg-transparent text-[15px] outline-none"
            />
            <span className="num shrink-0 text-[12px] text-ink-2">{ext}</span>
          </label>

          <div className="mt-3 flex items-center gap-3">
            {(['pdf', 'jpeg', 'png'] as Format[]).map((f, i) => (
              <span key={f} className="flex items-center gap-3">
                {i > 0 && <span className="text-[11px] text-ink-2">·</span>}
                <button
                  onClick={() => setFormat(f)}
                  aria-pressed={format === f}
                  className={`display inline-flex min-h-11 min-w-11 items-center justify-center border-b-2 px-1 text-[14px] ${
                    format === f ? 'border-ink text-ink' : 'border-transparent text-ink-2'
                  }`}
                >
                  {f}
                </button>
              </span>
            ))}
          </div>

          {/* Only what the controls above do not already say. Hidden in landscape:
              orientation is always "follow the page", and the room it costs pushes
              Bagikan below the fold. */}
          <dl className="mt-3 text-[11px] short:hidden">
            <Row label="Orientasi" value="Mengikuti halaman" />
          </dl>

          {err && <p className="mt-3 text-[12px] text-ink">{err}</p>}
        </div>

        <div className="mt-4 space-y-2 px-5 short:mt-2 short:space-y-1.5">
          {busy && progress ? (
            <>
              <button
                onClick={() => {
                  cancelRef.current = true
                }}
                className="bar-action gap-2"
              >
                <Icon name="close" size={15} />
                Batal
              </button>
              <p className="num text-center text-[12px] text-ink-2" aria-live="polite">
                Memproses {progress.done} / {progress.total}
              </p>
            </>
          ) : (
            <>
              <button onClick={() => run('download')} className="bar-action gap-2">
                <Icon name="download" size={15} />
                Unduh
              </button>
              {shareable && (
                <button onClick={() => run('share')} className="bar-outline gap-2">
                  <Icon name="share" size={13} />
                  Bagikan
                </button>
              )}
            </>
          )}
        </div>

        <p className="mt-2 px-5 text-center text-[10px] text-ink-2 short:hidden">
          {shareable
            ? 'Bagikan membuka menu sistem: WhatsApp, email, atau simpan ke Files.'
            : 'Bagikan langsung tidak tersedia di browser ini. File akan diunduh.'}
        </p>
      </div>
    </div>
  )
}

function Readout({ value, label, className = '' }: { value: string; label: string; className?: string }) {
  return (
    <div className={`min-w-0 ${className}`}>
      <div className="num whitespace-nowrap text-[17px] font-bold leading-none sm:text-[24px]">{value}</div>
      <div className="kicker mt-1">{label}</div>
    </div>
  )
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-baseline justify-between border-t border-hair py-2">
      <dt className="uppercase text-ink-2">{label}</dt>
      <dd className="font-medium text-ink">{value}</dd>
    </div>
  )
}
