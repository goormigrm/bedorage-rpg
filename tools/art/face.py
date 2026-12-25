#!/usr/bin/env python3
"""얼굴 손질 · 표정 그림: 캐릭터 모형을 정면에서 (빛 없이 색만) 그려 → 그림 모델로 표정만 바꾸고 → 달라진 자리만 모형의 UV 로 되쏜다.
  face.py [이름…] [--only blink,fire] [--keep]   → public/hd/char/<이름>_<표정>.webp + charSizes.ts 의 faces: true
   먼저 색 그림을 손본다: chars.json 의 base(고칠 말 — 3D 로 옮기며 뭉갠 눈 · 점) · label(모자 글자) → <이름>_base.png 를 모형의 색 그림으로 다시 묶는다 (charmesh --pack)
   keep = 표정을 바꿔도 남길 것 (콧수염 · 안경)
   --keep = 만들어 둔 표정 그림(<이름>_<표정>.png)이 있으면 그대로 쓴다 (손으로 고른 뒤 되쏘기만)
ComfyUI venv 의 파이썬으로 (numpy · scipy · PIL)
"""
import io, json, os, re, struct, subprocess, sys
import numpy as np
from PIL import Image, ImageDraw, ImageFont
from scipy.cluster.vq import kmeans2
from scipy.ndimage import gaussian_filter, map_coordinates, binary_dilation, binary_erosion, distance_transform_edt
from scipy.spatial import cKDTree

HERE = os.path.dirname(os.path.abspath(__file__)); ROOT = os.path.dirname(os.path.dirname(HERE))
SRC = os.path.expanduser('~/store/data/bedorage-rpg/art-src/char'); OUT = f'{ROOT}/public/hd/char'; TS = f'{ROOT}/src/render3d/hd/charSizes.ts'
C = json.load(open(f'{HERE}/chars.json'))
N, T = 1024, 1024
FONT = os.environ.get('KFONT', '/usr/share/fonts/truetype/nanum/NanumGothicBold.ttf')
KEEP = 'Keep everything else exactly the same: same egg body, same hair or hat, same clothes, same colors, same position, same size, same flat lighting, same plain background.'
BASE = 'This is a flat unlit front view texture of a 3D egg mascot. Clean it up: {} Everything else stays exactly the same: same silhouette, same position, same size, same proportions, same colors, same flat even unlit coloring, plain light gray background, no shading, no shadow.'
FACE = {
    'blink': 'Edit this image: the character is blinking, both eyes fully closed as simple gentle curved eyelid lines in skin color. Only the eyelids change: the mouth keeps exactly the same smile and the eyebrows stay the same. ' + KEEP,
    'fire': 'Edit this image: the character has a fierce determined battle expression, eyebrows angled down in a V shape, focused narrowed eyes, clenched teeth showing. ' + KEEP,
    'hurt': 'Edit this image: the character is in pain, eyes squeezed tightly shut in a wince like > <, eyebrows raised in the middle, mouth open in an "ouch" grimace. ' + KEEP,
    'down': 'Edit this image: the character is knocked out, both eyes are bold black X marks, mouth open with the tongue hanging out. ' + KEEP,
    'joy': 'Edit this image: the character is overjoyed, eyes closed in happy upward arcs like ^ ^, huge open laughing smile, rosy cheeks. ' + KEEP,
}


def glb(path):
    b = open(path, 'rb').read()
    n = struct.unpack_from('<I', b, 12)[0]
    j, d = json.loads(b[20:20 + n]), b[20 + n + 8:]
    def acc(i):
        a = j['accessors'][i]; v = j['bufferViews'][a['bufferView']]
        t = {5126: '<f4', 5125: '<u4', 5123: '<u2', 5121: 'u1'}[a['componentType']]; c = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3, 'VEC4': 4}[a['type']]
        st = v.get('byteStride', 0); o = v.get('byteOffset', 0) + a.get('byteOffset', 0); sz = np.dtype(t).itemsize * c
        if st and st != sz:
            r = np.frombuffer(d, 'u1', st * (a['count'] - 1) + sz, o)
            r = np.stack([r[k * st:k * st + sz] for k in range(a['count'])]); r = np.frombuffer(r.tobytes(), t)
        else: r = np.frombuffer(d, t, a['count'] * c, o)
        return r.reshape(-1, c) if c > 1 else r
    p = j['meshes'][0]['primitives'][0]; at = p['attributes']
    m = j['materials'][p.get('material', 0)]['pbrMetallicRoughness']['baseColorTexture']['index']
    im = j['images'][j['textures'][m].get('source', j['textures'][m].get('extensions', {}).get('EXT_texture_webp', {}).get('source'))]
    v = j['bufferViews'][im['bufferView']]
    tex = Image.open(io.BytesIO(d[v.get('byteOffset', 0):v.get('byteOffset', 0) + v['byteLength']])).convert('RGB')
    return acc(at['POSITION']).astype(np.float64), acc(at['TEXCOORD_0']).astype(np.float64), acc(p['indices']).reshape(-1, 3).astype(np.int64), tex


def raster(xy, attr, tri, size, z=None):
    """삼각형을 칠한다: xy = 화면 점(px) · attr = 점마다 값 → (값 그림, 덮인 자리). z 가 있으면 큰 쪽이 앞"""
    out = np.zeros((size, size, attr.shape[1])); zb = np.full((size, size), -1e9); hit = np.zeros((size, size), bool)
    for t in tri:
        a, b, c = xy[t]
        x0, y0 = np.floor(np.minimum(np.minimum(a, b), c)).astype(int); x1, y1 = np.ceil(np.maximum(np.maximum(a, b), c)).astype(int)
        x0, y0, x1, y1 = max(x0, 0), max(y0, 0), min(x1, size - 1), min(y1, size - 1)
        if x1 < x0 or y1 < y0: continue
        den = (b[1] - c[1]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[1] - c[1])
        if abs(den) < 1e-9: continue
        X, Y = np.meshgrid(np.arange(x0, x1 + 1) + 0.5, np.arange(y0, y1 + 1) + 0.5)
        u = ((b[1] - c[1]) * (X - c[0]) + (c[0] - b[0]) * (Y - c[1])) / den
        v = ((c[1] - a[1]) * (X - c[0]) + (a[0] - c[0]) * (Y - c[1])) / den
        w = 1 - u - v
        m = (u >= -1e-6) & (v >= -1e-6) & (w >= -1e-6)
        s = np.s_[y0:y1 + 1, x0:x1 + 1]
        if z is not None:
            d = u * z[t[0]] + v * z[t[1]] + w * z[t[2]]
            m &= d > zb[s]; zb[s][m] = d[m]
        out[s][m] = (u[..., None] * attr[t[0]] + v[..., None] * attr[t[1]] + w[..., None] * attr[t[2]])[m]
        hit[s] |= m
    return out, hit, zb


def look(im, x, y):
    return np.stack([map_coordinates(im[..., k], [y, x], order=1, mode='nearest') for k in range(im.shape[2])], -1)


args = sys.argv[1:]
only = [f for f in args[args.index('--only') + 1].split(',') if f in FACE] if '--only' in args else list(FACE)
names = [a for i, a in enumerate(args) if not a.startswith('--') and (i == 0 or args[i - 1] != '--only')] or [n for n in C if not n.startswith('npc_')]
for n in names:
    P, UV, tri, tex = glb(f'{SRC}/{n}.glb')
    r = np.radians(C[n].get('yaw', 0)); x, z = P[:, 0].copy(), P[:, 2].copy()
    P[:, 0], P[:, 2] = x * np.cos(r) + z * np.sin(r), -x * np.sin(r) + z * np.cos(r)
    P -= (P.min(0) + P.max(0)) / 2
    k = 0.9 * N / max(np.ptp(P[:, 0]), np.ptp(P[:, 1]))
    S = np.stack([N / 2 + P[:, 0] * k, N / 2 - P[:, 1] * k], -1)
    uv, hit, zb = raster(S, UV, tri, N, P[:, 2])
    # UV 칸마다: 정면 화면의 어디 · 앞을 보는가 · 가려지지 않았는가
    fn = np.cross(P[tri[:, 1]] - P[tri[:, 0]], P[tri[:, 2]] - P[tri[:, 0]])
    vn = np.zeros_like(P)
    for i in range(3): np.add.at(vn, tri[:, i], fn)
    vn /= np.linalg.norm(vn, axis=1, keepdims=True) + 1e-12
    maps = {}
    def back(sz):  # 정면 그림 → UV 그림(sz) 의 자리와 세기
        if sz not in maps:
            at, on, _ = raster(UV * sz, np.column_stack([S, P[:, 2], vn[:, 2]]), tri, sz)
            zz = map_coordinates(zb, [at[..., 1] - 0.5, at[..., 0] - 0.5], order=0, mode='nearest')
            see = on & (at[..., 3] > 0.12) & (at[..., 2] > zz - 0.02 * np.ptp(P[:, 1]))
            maps[sz] = at, on, np.where(see, np.clip((at[..., 3] - 0.12) / 0.25, 0, 1), 0), distance_transform_edt(~on, return_distances=False, return_indices=True)
        return maps[sz]
    def shoot(base, front, e, lo, png):  # front → e 로 달라진 자리만 base(UV 그림)에 얹는다 (lo = 0 이면 앞면을 통째로)
        sz = base.shape[0]; at, on, w, i = back(sz)
        d = np.where(hit[..., None], e - front, 0)
        if lo: d -= np.median(d[hit], 0)  # 전체 색이 조금 밀린 것
        big = gaussian_filter(np.abs(d).max(-1), 2)
        m = gaussian_filter(binary_dilation(big > lo, iterations=5).astype(float), 3) if lo else np.ones(big.shape)
        # 모형의 윤곽 바로 안쪽은 그림의 윤곽이 1 ~ 2점 어긋나 배경이 묻는다 → 뺀다
        m *= gaussian_filter(binary_erosion(hit, iterations=8).astype(float), 2)
        D = look(d * m[..., None], at[..., 0] - 0.5, at[..., 1] - 0.5)
        o = np.clip(base + D * w[..., None], 0, 1)
        o = np.where(on[..., None], o, o[i[0], i[1]])  # 조각 가장자리 밖으로 번지게 (밉맵 이음매)
        png(Image.fromarray((o * 255 + 0.5).astype(np.uint8)))
        return o, m.mean() * 100
    def view(base):
        f = np.full((N, N, 3), 0.8)
        f[hit] = look(base, uv[hit][:, 0] * base.shape[0] - 0.5, uv[hit][:, 1] * base.shape[0] - 0.5)
        return f
    def draw(name, prompt, refs):
        ep = f'{SRC}/{n}_{name}.png'
        if not ('--keep' in args and os.path.exists(ep)):
            subprocess.run([sys.executable, f'{HERE}/art.py', 'img', ep, prompt, *[x for r in refs for x in ('--ref', r)], '--seed', str(C[n].get('fseed', 1))], check=True)
        return Image.open(ep).convert('RGB').resize((N, N), Image.LANCZOS)
    big = np.asarray(tex.resize((2048, 2048), Image.LANCZOS), np.float64) / 255
    # 뒤통수처럼 정면 그림이 닿지 않는 곳의 얼룩: chars.json 의 back = [{y: [아래, 위](키의 비율), from: 얼룩 색, tol: 이만큼 비슷하면, to: 바꿀 색, nz: 앞면까지면 2, dots: 그 자리에 찍을 물방울 색}]
    for q in C[n].get('back', []):
        at = back(2048)[0]; y = 1 - (at[..., 1] - S[:, 1].min()) / np.ptp(S[:, 1]); rgb = lambda h: np.array([int(h[i:i + 2], 16) for i in (1, 3, 5)]) / 255
        m = (at[..., 3] < q.get('nz', 0.6)) & (y > q['y'][0]) & (y < q['y'][1]) & (np.abs(big - rgb(q['from'])).max(-1) < q['tol'])
        m = gaussian_filter(binary_dilation(m, iterations=2).astype(float), 1.5)[..., None]
        big = big * (1 - m) + rgb(q['to']) * m
        if 'dots' in q:  # 옆 · 뒤의 뭉갠 물방울을 고르게 다시: 높이 줄마다 둘레를 나눠 엇갈려 찍는다
            H = np.ptp(P[:, 1]); X, Y, Z = (at[..., 0] - N / 2) / k, (N / 2 - at[..., 1]) / k, at[..., 2]
            row = np.round(Y / (0.075 * H)).astype(int); R = np.hypot(X, Z); cnt = np.ones(R.shape)
            for j in np.unique(row[m[..., 0] > 0.5]): on = (row == j) & (m[..., 0] > 0.5); cnt[on] = max(4, round(2 * np.pi * np.median(R[on]) / (0.1 * H)))
            t = np.arctan2(X, Z) / (2 * np.pi) * cnt + (row % 2) / 2
            d = np.hypot((t - np.round(t)) / cnt * 2 * np.pi * R, Y - row * 0.075 * H)
            s = np.clip((0.018 * H - d) / (0.004 * H) + 0.5, 0, 1)[..., None] * m
            big = big * (1 - s) + rgb(q['dots']) * s
    save = lambda a, p: Image.fromarray((a * 255 + 0.5).astype(np.uint8)).save(p)
    f0 = view(big); save(f0, f'{SRC}/{n}_raw.png')
    e = draw('clean', BASE.format(C[n]['base']), [f'{SRC}/{n}_raw.png']) if 'base' in C[n] else Image.open(f'{SRC}/{n}_raw.png')
    if 'label' in C[n]:  # 모자의 이름표 글자 — 그림 모델은 한글을 못 쓴다
        l = C[n]['label']
        ImageDraw.Draw(e).text(l['xy'], l['text'], fill=l['color'], font=ImageFont.truetype(FONT, l['size']), anchor='mm')
    e = np.asarray(e, np.float64) / 255
    # 손본 색(피부 · 머리 · 옷)을 옆 · 뒤에도: 앞면 색을 무리 짓고 무리마다 바뀐 만큼을 색 그림 전체에 준다 → 그 위에 앞면을 통째로 얹는다
    ok = binary_erosion(hit, iterations=8); a, b = f0[ok][::7], e[ok][::7]
    c = kmeans2(a, 14, minit='++', seed=1)[0]; near = cKDTree(c).query(a)[1]
    dc = np.array([np.median((b - a)[near == k], 0) if (near == k).any() else np.zeros(3) for k in range(len(c))])
    dd, ii = cKDTree(c).query(big, k=3); w = 1 / (dd + 0.02) ** 4; big = np.clip(big + (dc[ii] * (w / w.sum(-1, keepdims=True))[..., None]).sum(-2), 0, 1)
    f0 = view(big)
    big, k0 = shoot(big, f0, e, 0, lambda im: im.save(f'{SRC}/{n}_base.png'))
    print(n, 'base', f'{k0:.1f}%', flush=True)
    subprocess.run([sys.executable, f'{HERE}/charmesh.py', n, '--pack'], check=True)
    base = np.asarray(Image.fromarray((big * 255 + 0.5).astype(np.uint8)).resize((T, T), Image.LANCZOS), np.float64) / 255
    front = view(big); fp = f'{SRC}/{n}_front.png'; save(front, fp)
    for f in only:
        e = np.asarray(draw(f, C[n].get('face', {}).get(f, FACE[f]) + (f'Keep the {C[n]["keep"]}.' if 'keep' in C[n] else ''), [fp]), np.float64) / 255
        out = f'{OUT}/{n}_{f}.webp'
        _, k1 = shoot(base, front, e, 0.09, lambda im: im.save(out, quality=86, method=6))
        print(n, f, f'{k1:.1f}%', os.path.getsize(out) // 1024, 'KB', flush=True)
