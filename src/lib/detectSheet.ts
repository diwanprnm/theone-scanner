import { detectQuad } from './detect'
import { detectQuadModel, modelReady } from './detectModel'
import type { Quad } from './types'

/**
 * Auto-crop, best available. The model is tried first because it holds up where
 * the classic detector does not (paper filling the frame, white on pale), then
 * `detectQuad` covers the model's own misses (it is still only 44% pass@20 on
 * real photos). Two independent detectors that agree less than half the time
 * are worth running both of: whichever returns a plausible sheet wins, and
 * `isBadQuad` inside each one already filtered the implausible ones.
 *
 * While the model is still downloading, the classic detector answers at once
 * instead of the capture UI waiting on 42 MB of wasm and weights. `warmModel`
 * starts that download at app launch, so in practice it is only the first
 * capture after a cold start that misses out.
 */
export async function detectSheet(bitmap: ImageBitmap): Promise<Quad | null> {
  if (!modelReady()) return detectQuad(bitmap)
  const model = await detectQuadModel(bitmap).catch(() => null)
  return model ?? detectQuad(bitmap)
}
