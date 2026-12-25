#!/usr/bin/env python3
"""화면(UI) 그림: ui.json 의 글 → D: art-src/ui/<묶음>_<이름>.png → public/hd/ui/<묶음>/<이름>.webp
  ui.py [이름…] [--pack]    묶음: skill = 꽉 찬 네모 그림(128) · item = 배경을 뺀 물건(128) · hud = 배경을 뺀 테두리(512)
그 밖에 만들어 둔 그림에서: weapon(무기 아이콘 — kit w_*) · face(캐릭터 얼굴) · npc
ComfyUI venv 의 파이썬으로 (PIL)"""
import json, os, subprocess, sys
import numpy as np
from PIL import Image, ImageDraw, ImageFont
from scipy import ndimage
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import art
HERE = os.path.dirname(os.path.abspath(__file__)); ROOT = os.path.dirname(os.path.dirname(HERE))
A = os.path.expanduser('~/store/data/bedorage-rpg/art-src'); SRC = f'{A}/ui'; OUT = f'{ROOT}/public/hd/ui'
FONT = '/usr/share/fonts/truetype/nanum/NanumGothicBold.ttf'
STYLE = {
    'skill': 'Square ability icon for an AAA action RPG, richly painted digital art: {}. One strong readable focal subject filling the frame, dramatic rim lighting, deep dark background with colored glow, high contrast, no text, no letters, no frame, no border.',
    'item': 'Single inventory item icon for an AAA action RPG: {}. Highly detailed realistic painted render, three-quarter view, centered, fills the frame, crisp edges, strong rim light, plain light grey background, no text, no cast shadow.',
    'place_d': 'Epic loading screen key art for an AAA dark fantasy action RPG: {}. Wide cinematic environment painting, volumetric light, rich detail, moody dramatic composition, dark lower third, no people, no text, no logo.',
    'place_b': 'Charming loading screen key art for a premium colorful family adventure game: {}. Wide cinematic environment painting, soft 3D toy look, bright daylight, saturated pastel colors, rich detail, no people, no text, no logo.',
    'story_d': 'Cinematic cutscene painting for an AAA dark fantasy action RPG: {}. Masterful painterly digital illustration, dramatic volumetric light, rich color contrast, emotional storytelling composition, the lower quarter darker and calm, no text, no letters, no logo.',
    'story_b': 'Still frame from a premium 3D animated family film: {}. Soft global illumination, saturated pastel colors, rich toy like detail, joyful storytelling composition, no text, no letters, no logo.',
    'fx': 'Visual effects sprite: {}. Centered, isolated on a pure solid black background, fills most of the frame without touching the edges, high detail, monochrome white and grey unless fire, no text.',
    'ink': 'Texture decal: {}. Viewed exactly from straight above, flat, isolated on a pure solid white background, glossy wet highlights, high detail, centered, does not touch the edges, no text, no shadow.',
    'hud': 'Game user interface element: {}. Highly detailed realistic metal render, soft studio light, plain pure black background, no text.',
}
U = json.load(open(f'{HERE}/ui.json')); C = json.load(open(f'{HERE}/chars.json')); K = json.load(open(f'{HERE}/kit.json'))
W = {n[2:]: n[2:] for n in K if n.startswith('w_') and 'water' not in n and n not in ('w_bow', 'w_shield')} | {'pistol': 'smg', 'revolver': 'smg', 'cello': 'violin'}

SIZE = {'skill': (768, 768), 'place': (1536, 864), 'story': (1536, 864), 'fx': (768, 768), 'ink': (768, 768)}

THING = {'npc_stash': 'd_stash', 'npc_trial': 'd_trial', 'npc_trial_b': 'b_trial'}  # 사람이 아닌 마을 자리: 소품 그림


def cut(src):
    """배경을 뺀 그림 (한 번 해 두면 그대로 쓴다)"""
    o = src[:-4] + '_cut.png'
    if not os.path.exists(o) or os.path.getmtime(o) < os.path.getmtime(src):
        g = art.Graph(); im = g.add('LoadImage', image=art.upload(src))
        m = g.add('RemoveBackground', bg_removal_model=g.add('LoadBackgroundRemovalModel', bg_removal_name='birefnet.safetensors')(), image=im())
        g.add('SaveImage', images=g.add('JoinImageWithAlpha', image=im(), alpha=g.add('InvertMask', mask=m())())(), filename_prefix='img/c')
        Image.open(art.run(g)[-1]).save(o)
    return Image.open(o).convert('RGBA')


def fit(im, size, pad=0.04, top=None):
    """투명한 둘레를 잘라 네모 안에. top = 위에서 이만큼(폭의 배수)만 — 얼굴 (머리가 길어 턱이 잘리면 chars.json 의 "top" 을 늘린다)"""
    b = im.getchannel('A').point(lambda a: 255 if a > 24 else 0).getbbox(); im = im.crop(b)
    if top: im = im.crop((0, 0, im.width, min(im.height, int(im.width * top))))
    k = size * (1 - 2 * pad) / max(im.size); im = im.resize((max(1, round(im.width * k)), max(1, round(im.height * k))), Image.LANCZOS)
    o = Image.new('RGBA', (size, size)); o.paste(im, ((size - im.width) // 2, (size - im.height) // 2 if not top else size - im.height)); return o


# 이야기 그림의 주인공 넷: 바탕 그림 한 장씩 + 생김새를 글로도 적어야 서로 섞이지 않는다
CREW = ['cheolmyeon', 'chim', 'dangun', 'oknyang']
CREW_TEXT = 'these four different egg shaped cartoon characters, each looking exactly like its own reference image: (1) a red egg with tall spiky black hair with one white star, big ears, sleepy eyes and a black shirt, (2) a slim light tan skinned man with side parted swept back black hair, no hat, thick eyebrows, a short neat black beard along the jaw with a thin mustache and a plain white t-shirt, (3) a fair skinned egg with a slim face, fluffy messy black hair with thick bangs, narrow sleepy eyes, no glasses and a blue polka dot jacket with a white bow tie, (4) a fair skinned egg with straight black bowl cut bangs, round glasses with a thin dark frame and clear lenses, a white over-ear headset and a golden orange hoodie, all four'
WHO = {'crew': (CREW, CREW_TEXT), 'npc_elder': (['npc_elder'], 'the egg shaped cartoon grandfather exactly like the reference image, with a round egg body and no neck,'), 'npc_momo': (['npc_momo'], 'the egg shaped cartoon park guide girl exactly like the reference image, with a round egg body and no neck,')}


def hollow(im, size):
    """테두리만: 바깥(모서리)과 가운데의 검은 곳을 투명하게, 테두리에 꼭 맞게 자른다"""
    a = np.asarray(im.convert('RGB')).astype(np.float32); d = ndimage.gaussian_filter(a.max(2), 1) < 20
    lab, _ = ndimage.label(d); h, w = d.shape
    hole = np.isin(lab, [v for v in {lab[2, 2], lab[2, w - 3], lab[h - 3, 2], lab[h - 3, w - 3], lab[h // 2, w // 2]} if v])
    al = ndimage.gaussian_filter((~hole).astype(np.float32), 1.2) * 255
    o = Image.fromarray(np.dstack([a, al]).astype(np.uint8), 'RGBA')
    return o.crop(o.getchannel('A').point(lambda v: 255 if v > 128 else 0).getbbox()).resize((size, size), Image.LANCZOS)


names = [a for a in sys.argv[1:] if not a.startswith('--')] or [*U, *[f'weapon/{n}' for n in W], *[f'face/{n}' for n in C], 'face/npc_stash', 'face/npc_trial', 'face/npc_trial_b']
for n in names:
    grp, name = n.split('/'); out = f'{OUT}/{n}.webp'; os.makedirs(os.path.dirname(out), exist_ok=True)
    if os.path.exists(out) and '--pack' not in sys.argv: continue
    if grp == 'weapon': im = fit(cut(f'{A}/kit/w_{W[name]}.png').rotate(0 if name == 'crossbow' else 32, Image.BICUBIC, expand=True), 128)
    elif name in THING: im = fit(cut(f'{A}/kit/{THING[name]}.png'), 192)
    elif grp == 'face':
        im = fit(cut(f'{A}/char/{name}_{C[name]["seed"]}.png'), 192, 0, C[name].get('top', 1.0)); l = C[name].get('label')
        if l and 'face' in l: ImageDraw.Draw(im).text(l['face'][:2], l['text'], fill=l['color'], font=ImageFont.truetype(FONT, l['face'][2]), anchor='mm')
    else:
        png = f'{SRC}/{grp}_{name}.png'
        if not os.path.exists(png): subprocess.run([sys.executable, f'{HERE}/art.py', 'img', png, STYLE[grp + name[1::-1] if grp in ('place', 'story') else grp].format(U[n].format(**{k: t for k, (_, t) in WHO.items()})), *[a for k, (cs, _) in WHO.items() if f'{{{k}}}' in U[n] for c in cs for a in ('--ref', f'{A}/char/{c}_{C[c]["seed"]}.png')], '--seed', '1', '--w', str(SIZE.get(grp, (1024, 1024))[0]), '--h', str(SIZE.get(grp, (1024, 1024))[1])], check=True)
        if grp in ('fx', 'ink'): continue  # fx.py 가 묶는다
        im = Image.open(png).convert('RGB').crop((88, 0, 1448, 765)) if grp in ('place', 'story') else Image.open(png).convert('RGB').resize((128, 128), Image.LANCZOS) if grp == 'skill' else fit(cut(png), 128) if grp == 'item' else Image.open(png)
        if grp == 'hud': im = hollow(im, 256 if name.startswith('slot') else 512)
    im.save(out, quality=80 if grp in ('place', 'story') else 88, method=6)
