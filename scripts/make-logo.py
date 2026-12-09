"""Cut the brand sheet into app assets.

Source: the Gemini-generated brand sheet (2000x2000, black on white). This
keeps the mark and wordmark as alpha mattes instead of tracing paths, so the
shapes stay exactly as drawn.

  public/logo.png        mark + wordmark lockup for the Library header
  public/icon-192.png    app icon (white mark on ink square)
  public/icon-512.png    same, 512

Run: python scripts/make-logo.py <brand-sheet.jpg>
"""
import sys

import numpy as np
from PIL import Image

# Measured on the 2000x2000 sheet.
MARK = (609, 552, 1391, 1137)
WORDMARK = (521, 1245, 1480, 1365)
INK = (10, 10, 10)


def matte(im, box):
    """Black-on-white crop -> RGBA of ink over transparency, antialiasing kept.

    JPEG leaves a gray wash on the white field; the ramp cuts it to zero so the
    lockup has no ghost box around the letters.
    """
    crop = im.crop(box).convert('L')
    a = np.asarray(crop, dtype=np.float32)
    alpha = np.clip((246 - a) / 190, 0, 1) * 255
    rgba = np.zeros((*a.shape, 4), dtype=np.uint8)
    rgba[..., :3] = INK
    rgba[..., 3] = alpha.astype(np.uint8)
    return Image.fromarray(rgba, 'RGBA')


def lockup(mark, word):
    """Mark at left, wordmark at right, on the ratio the brand sheet uses."""
    cap = word.height
    mark_h = round(cap * 1.5)
    mark_w = round(mark.width * mark_h / mark.height)
    gap = round(cap * 0.57)
    h = mark_h
    out = Image.new('RGBA', (mark_w + gap + word.width, h), (0, 0, 0, 0))
    out.alpha_composite(mark.resize((mark_w, mark_h), Image.LANCZOS), (0, 0))
    out.alpha_composite(word, (mark_w + gap, (h - cap) // 2))
    return out


def app_icon(mark, size):
    """White mark on a full-bleed ink square. Launchers do the masking.

    The mark spans 60% of the width so it clears the 80% maskable safe circle.
    """
    s = size * 4
    bg = Image.new('RGBA', (s, s), (*INK, 255))
    mw = round(s * 0.6)
    mh = round(mark.height * mw / mark.width)
    white = Image.new('RGBA', mark.size, (255, 255, 255, 255))
    white.putalpha(mark.getchannel('A'))
    bg.alpha_composite(white.resize((mw, mh), Image.LANCZOS), ((s - mw) // 2, (s - mh) // 2))
    return bg.resize((size, size), Image.LANCZOS)


def main(src):
    im = Image.open(src)
    mark = matte(im, MARK)
    word = matte(im, WORDMARK)
    lockup(mark, word).save('public/logo.png')
    app_icon(mark, 192).save('public/icon-192.png')
    app_icon(mark, 512).save('public/icon-512.png')


if __name__ == '__main__':
    main(sys.argv[1])
