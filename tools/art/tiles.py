#!/usr/bin/env python3
"""☀ 바닥 재질 그림 (잔디 · 젤리 · 과자 …): 글 → 그림 → 이음매 없이 · 높이 · 노멀 → D: polyhaven 폴더에 같은 이름 꼴로 (packground.py 가 그대로 쓴다)
  ~/work/tools/ComfyUI/.venv/bin/python tools/art/tiles.py [이름…]"""
import os, subprocess, sys
import numpy as np
from PIL import Image, ImageFilter
HERE = os.path.dirname(os.path.abspath(__file__))
SRC = os.path.expanduser('~/store/data/bedorage-rpg/art-src/polyhaven')
STYLE = 'Seamless tileable texture, straight top-down orthographic view filling the whole frame: {}. Premium stylized 3D cartoon game ground material, soft rounded shapes, evenly spread small details, uniform flat diffuse lighting, no shadows of objects, no horizon, no perspective, no border, no text.'
T = {
    'k_grass': ('lush short cartoon grass lawn made of thousands of tiny soft rounded blades, fresh spring green with slightly lighter tips', 1.0),
    'k_clover': ('cartoon green clover and tiny white daisy flowers meadow, dense small round leaves', 1.0),
    'k_candygrass': ('fluffy pastel pink cotton candy grass, soft tiny tufts', 1.0),
    'k_frost': ('thick glossy white and pale mint cake frosting with gentle swirls and a few tiny colorful sprinkles', 0.8),
    'k_cookie': ('golden brown baked cookie surface with small cracks and scattered chocolate chips', 0.9),
    'k_choco': ('glossy dark chocolate crumble soil, small rounded chocolate pieces', 1.0),
    'k_biscuit': ('grid of square butter biscuits with rounded corners laid side by side, tiny holes, thin cream between them', 1.0),
    'k_jelly': ('glossy green jelly surface with soft bumps and tiny bubbles inside', 0.8),
    'k_honey': ('golden honeycomb with rounded hexagon wax cells partly filled with glossy honey', 1.0),
    'k_stars': ('soft plush deep blue carpet with small scattered pastel yellow and white woven stars', 0.6),
    'k_foam': ('interlocking foam puzzle play mat tiles in pastel mint, pink, yellow and sky blue, soft matte rubber', 0.9),
    'k_confetti': ('smooth lavender rubber playground floor covered with tiny scattered pastel confetti chips', 0.6),
    'k_water': ('shallow clear turquoise swimming pool bottom, small square aqua mosaic tiles', 0.7),
    'k_pebble': ('smooth rounded pastel river pebbles tightly packed, white, pink, mint and sky blue', 1.0),
    'k_plank': ('wide light maple wooden toy planks with rounded edges, warm honey color', 0.9),
    'k_night': ('soft lilac and violet cartoon grass lawn at dusk, tiny rounded blades, a few glowing tiny flowers', 1.0),
}
for n in sys.argv[1:] or T:
    p, k = T[n]
    png = f'{SRC}/{n}_src.png'
    if not os.path.exists(png):
        subprocess.run([sys.executable, f'{HERE}/art.py', 'img', png, STYLE.format(p), '--seed', '5'], check=True)
    a = np.asarray(Image.open(png).convert('RGB').resize((1024, 1024), Image.LANCZOS), np.float32) / 255
    # 이음매: 반 칸 민 그림의 가운데 십자(이음매)를 원래 그림으로 부드럽게 덮는다
    # 큰 밝기 얼룩은 먼저 지운다
    low = np.stack([np.asarray(Image.fromarray((a[..., i] * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(120)), np.float32) / 255 for i in range(3)], -1)
    a = np.clip(a * (low.mean((0, 1)) / np.maximum(low, 0.05)), 0, 1)
    b = np.roll(a, (512, 512), (0, 1))
    t = np.abs(np.linspace(-1, 1, 1024, dtype=np.float32))
    m = np.maximum(np.clip((0.22 - np.minimum(t, 1)) / 0.14, 0, 1)[None, :], np.clip((0.22 - np.minimum(t, 1)) / 0.14, 0, 1)[:, None])
    edge = np.minimum(np.clip((1 - t) / 0.12, 0, 1)[None, :], np.clip((1 - t) / 0.12, 0, 1)[:, None])
    m = (m * edge)[..., None]; m = m * m * (3 - 2 * m)
    c = b * (1 - m) + a * m
    h = np.asarray(Image.fromarray((c.mean(-1) * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(1.5)), np.float32) / 255
    h2 = np.stack([np.roll(h, 1, 1) - np.roll(h, -1, 1), np.roll(h, -1, 0) - np.roll(h, 1, 0)], -1) * 5 * k
    z = 1 / np.sqrt(1 + (h2 ** 2).sum(-1))
    nrm = np.dstack([h2[..., 0] * z, h2[..., 1] * z, z]) * 0.5 + 0.5
    lo, hi = np.percentile(h, 2), np.percentile(h, 98)
    hh = np.clip((h - lo) / (hi - lo), 0, 1)
    sv = lambda x, s: Image.fromarray((np.clip(x, 0, 1) * 255 + 0.5).astype(np.uint8)).save(f'{SRC}/{n}_{s}.jpg', quality=95)
    sv(c, 'diff'); sv(nrm, 'nor_gl'); sv(hh, 'disp'); sv(np.dstack([0.75 + 0.25 * hh, 0 * hh + 0.8, 0 * hh]), 'arm')
    print(n, flush=True)
