import { detectSheet } from './detectSheet'
import { JPEG_QUALITY, MAX_DIM, type Halaman, type Quad, type Size } from './types'
import { fullQuad } from './warp'

/** Downscale a decoded image to MAX_DIM long edge and encode as JPEG. */
export async function normalizeSource(bitmap: ImageBitmap): Promise<{ blob: Blob; size: Size }> {
  const scale = Math.min(1, MAX_DIM / Math.max(bitmap.width, bitmap.height))
  const w = Math.max(1, Math.round(bitmap.width * scale))
  const h = Math.max(1, Math.round(bitmap.height * scale))
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  canvas.getContext('2d')!.drawImage(bitmap, 0, 0, w, h)
  const blob = await toBlob(canvas, 'image/jpeg', JPEG_QUALITY)
  return { blob, size: { w, h } }
}

export function toBlob(canvas: HTMLCanvasElement, type: string, quality?: number): Promise<Blob> {
  return new Promise((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Encode gagal'))), type, quality),
  )
}

export async function decode(blob: Blob): Promise<ImageBitmap> {
  return createImageBitmap(blob, { imageOrientation: 'from-image' })
}

/**
 * A unique id that works off a secure origin.
 *
 * `crypto.randomUUID` only exists on HTTPS and localhost. Testing the app from a
 * phone over `http://192.168.x.x` is a plain insecure origin, so the call throws
 * and the whole "new document" path dies with it. `crypto.getRandomValues` has no
 * such restriction, and a 128-bit hex string is all this id needs to be.
 */
export function newId(): string {
  const b = new Uint8Array(16)
  crypto.getRandomValues(b)
  return Array.from(b, (v) => v.toString(16).padStart(2, '0')).join('')
}

export function newHalaman(src: Blob, size: Size, crop: Quad = fullQuad(size)): Halaman {
  return {
    id: newId(),
    size,
    src,
    crop,
    filter: 'original',
    rotation: 0,
  }
}

/**
 * Load an uploaded File into a Halaman, rejecting formats the browser cannot decode.
 * The crop is detected on the *stored* (downscaled) copy, so its coordinates are
 * in the same space as `size` — detecting on the original would land the quad
 * outside the image for any photo over 2000px.
 */
export async function halamanFromFile(file: File): Promise<Halaman> {
  const bitmap = await decode(file)
  try {
    const { blob, size } = await normalizeSource(bitmap)
    const small = await decode(blob)
    try {
      return newHalaman(blob, size, (await detectSheet(small)) ?? fullQuad(size))
    } finally {
      small.close()
    }
  } finally {
    bitmap.close()
  }
}