#!/usr/bin/env python3
"""이펙트 그림 묶음: art-src/ui/{fx,ink}_*.png (ui.py 가 만든다) → public/hd/fx/{atlas,decal}.webp
  atlas 4×4 (검은 바탕 그림): RGB = 밝기 · A = 모양   (src/render3d/fxAtlas.ts 의 FX)
  decal 4×3 (흰 바탕 그림): RGB = 두께(볼록함) · A = 모양  (src/render3d/blood.ts)
ComfyUI venv 의 파이썬으로 (PIL · numpy · scipy)"""
import os
import numpy as np
from PIL import Image
from scipy import ndimage
A = os.path.expanduser('~/store/data/bedorage-rpg/art-src/ui'); OUT = os.path.join(os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__)))), 'public/hd/fx')
C = 256
FX = ['smoke3', 'smoke1', 'smoke2', '-smoke3', 'fire1', 'fire3', 'fire4', 'muzzle1', 'muzzle2', 'shock', 'rune', 'slash', 'bolt', '~splash1', '~splash2', '~blood7']
INK = ['blood0', 'blood1', 'blood2', 'blood3', 'blood4', 'blood5', 'blood7', 'splash2', 'scorch', 'crack']


def load(kind, name): return np.asarray(Image.open(f'{A}/{kind}_{name}.png').convert('RGB')).astype(np.float32)


def ink(name):
    a = load('ink', name); h, w = a.shape[:2]
    if name == 'crack':
        r = np.hypot(*np.mgrid[-1:1:h * 1j, -1:1:w * 1j]); al = np.clip((95 - ndimage.gaussian_filter(a.min(2), 0.8)) / 60, 0, 1) * np.clip((0.7 - r) / 0.25, 0, 1); return al, al
    al = np.clip((248 - a[..., 1:].min(2)) / 80, 0, 1)
    if name == 'scorch':
        r = np.hypot(*np.mgrid[-1:1:h * 1j, -1:1:w * 1j]); return al * np.clip((0.75 - r) / 0.45, 0, 1), 1 - a.mean(2) / 255
    al = np.maximum(al, ndimage.binary_fill_holes(al > 0.5))
    return al, np.sqrt(np.clip(ndimage.distance_transform_edt(al > 0.5) / 16, 0, 1))


def light(name):
    a = load('fx', name).max(2) / 255; a = np.clip((a - 0.03) / 0.97, 0, 1)
    return a ** (0.75 if name.startswith('smoke') else 1), a


def fit(al, v, pad, keep=False):
    """모양을 칸에 꽉 차게 (keep = 원래 자리 그대로)"""
    im = Image.fromarray((np.dstack([v, v, v, al]).clip(0, 1) * 255).astype(np.uint8), 'RGBA')
    if not keep:
        b = im.getchannel('A').point(lambda x: 255 if x > 20 else 0).getbbox(); s = max(b[2] - b[0], b[3] - b[1]) / 2; x, y = (b[0] + b[2]) / 2, (b[1] + b[3]) / 2
        im = im.crop((int(x - s), int(y - s), int(x + s), int(y + s)))
    n = C - 2 * pad; o = Image.new('RGBA', (C, C)); o.paste(im.resize((n, n), Image.LANCZOS), (pad, pad)); return o


def sheet(cells, rows, out):
    s = Image.new('RGBA', (C * 4, C * rows))
    for i, c in enumerate(cells): s.paste(c, (i % 4 * C, i // 4 * C))
    # 투명한 곳의 색이 가장자리에 검게 배지 않게 가까운 색으로 채운다
    a = np.asarray(s).copy(); idx = ndimage.distance_transform_edt(a[..., 3] < 24, return_indices=True)[1]; a[..., :3] = a[..., :3][tuple(idx)]
    os.makedirs(OUT, exist_ok=True); Image.fromarray(a, 'RGBA').save(f'{OUT}/{out}.webp', quality=86, method=6, exact=True); print(out, os.path.getsize(f'{OUT}/{out}.webp') // 1024, 'KB')


cells = []
for n in FX:
    if n[0] == '~': cells.append(fit(*ink(n[1:]), 6)); continue
    c = fit(*light(n.lstrip('-')), 4, n == 'bolt'); cells.append(c.transpose(Image.FLIP_LEFT_RIGHT).rotate(130, Image.BICUBIC) if n[0] == '-' else c)
sheet(cells, 4, 'atlas')
sheet([fit(*ink(n), 5) for n in INK], 3, 'decal')


def glow(name, box, size):
    """검은 바탕 빛 그림 (더하기로 그리니 투명은 필요 없다): box = 잘라 낼 자리 (0~1)"""
    im = Image.open(f'{A}/fx_{name}.png').convert('L'); w, h = im.size
    im = im.crop((int(box[0] * w), int(box[1] * h), int(box[2] * w), int(box[3] * h)))
    if name == 'beam': o = Image.new('L', (im.width * 2, im.height)); o.paste(im, (0, 0)); o.paste(im.transpose(Image.FLIP_LEFT_RIGHT), (im.width, 0)); im = o  # 이어 붙게 거울로
    im = im.resize(size, Image.LANCZOS).point(lambda v: round((max(0, v - 6) / 249) ** (1.7 if name in ('ring', 'ray') else 1) * 255)); im.save(f'{OUT}/{name}.webp', quality=84, method=6); print(name, os.path.getsize(f'{OUT}/{name}.webp') // 1024, 'KB')


# 스킬 빛 (src/render3d/skillfx.ts)
for n, b, s in [('ring', (0.02, 0.02, 0.98, 0.98), (512, 512)), ('ray', (0.02, 0.0, 0.98, 1), (512, 512)), ('beam', (0, 0.3, 0.36, 0.7), (512, 128)), ('shaft', (0.3, 0, 0.7, 1), (256, 512)), ('circle_d', (0.08, 0.08, 0.92, 0.92), (512, 512)), ('circle_b', (0.08, 0.08, 0.92, 0.92), (512, 512))]: glow(n, b, s)
