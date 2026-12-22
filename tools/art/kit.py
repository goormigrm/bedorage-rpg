#!/usr/bin/env python3
"""소품 모형을 목록대로 만든다: 그림 → 3D → 줄이기 → public/hd/kit/<이름>.glb + src/render3d/hd/kitSizes.ts
  kit.py [이름…] [--img]   (--img = 그림까지만 — 고르기 전에 본다). 이미 있는 것은 건너뛴다. 다시 만들려면 D: 의 그 파일을 지운다
목록은 kit.json: {"이름": {"p": 글, "h"|"w": 칸, "faces": n, "tex": n, "seed": n, "yaw": 도, "fill": 작을수록 큰 구멍도 메움(기본 20), "remesh": 촘촘함(기본 768), "turn": 1 = 그린 뒤 왼쪽으로 눕힘, "raw": 1 = 글을 그대로}} · 이름 앞 d_ 어두움 · b_ 밝음 · w_ 손에 드는 무기(길이 1)
"""
import json, os, re, subprocess, sys
HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(os.path.dirname(HERE))
SRC = os.path.expanduser('~/store/data/bedorage-rpg/art-src/kit')
OUT = f'{ROOT}/public/hd/kit'
STYLE = {
    'd': 'Single isolated game asset: {}. Dark fantasy action RPG environment prop, realistic, highly detailed, weathered, physically based materials. Full object visible, centered, three-quarter view from slightly above, plain light grey background, soft even studio lighting, no ground, no cast shadow, no text.',
    'b': 'Single isolated game asset: {}. Premium stylized 3D game prop, chunky rounded shapes, smooth soft-touch vinyl and clay materials, cheerful saturated pastel colors, crisp clean details. Full object visible, centered, three-quarter view from slightly above, plain light grey background, soft even studio lighting, no ground, no cast shadow, no text.',
    'w': 'Single isolated game weapon asset: {}. AAA action game weapon model, realistic materials with subtle stylized readable shapes, fine wear on the edges, engraved details. Strict orthographic side view, perfectly horizontal, muzzle or tip pointing to the right, whole weapon visible, centered, plain light grey background, soft even studio lighting, no hands, no cast shadow, no text.',
}
kit = json.load(open(f'{HERE}/kit.json'))
names = [a for a in sys.argv[1:] if not a.startswith('--')] or list(kit)
os.makedirs(SRC, exist_ok=True); os.makedirs(OUT, exist_ok=True)
sizes = f'{ROOT}/src/render3d/hd/kitSizes.ts'
for n in names:
    k = kit[n]; png, raw, glb = f'{SRC}/{n}.png', f'{SRC}/{n}.glb', f'{OUT}/{n}.glb'
    if not os.path.exists(png):
        subprocess.run([sys.executable, f'{HERE}/art.py', 'img', png, k['p'] if k.get('raw') else STYLE[n[0]].format(k['p']), '--seed', str(k.get('seed', 1))], check=True)
        if k.get('turn'):  # 세워야 제 모양으로 그려지는 것 (바이올린) — 그린 뒤 눕힌다
            os.rename(png, png + '.up'); subprocess.run(['ffmpeg', '-v', 'error', '-y', '-f', 'image2', '-i', png + '.up', '-vf', 'transpose=2', png], check=True); os.remove(png + '.up')
    if '--img' in sys.argv: continue
    if not os.path.exists(raw):
        subprocess.run([sys.executable, f'{HERE}/art.py', 'mesh', png, raw, '--faces', str(k.get('faces', 4000)), '--tex', '2048', '--res', str(k.get('res', 1024)), '--fill', str(k.get('fill', 20)), '--remesh', str(k.get('remesh', 768))])
        if not os.path.exists(raw): print('실패', n, flush=True); continue
    if os.path.exists(glb) and os.path.getmtime(glb) > os.path.getmtime(raw) and '--pack' not in sys.argv: continue
    r = subprocess.run(['node', f'{HERE}/pack.mjs', raw, glb, *(['--h', str(k['h'])] if 'h' in k else ['--w', str(k['w'])]), '--tex', str(k.get('tex', 1024)), '--yaw', str(k.get('yaw', 0))], check=True, capture_output=True, text=True).stdout.strip()
    print(r, flush=True)
    dim = re.search(r'\[(.*?)\]', r)[1]
    s = open(sizes).read()
    s = re.sub(rf'^  {n}: .*\n', '', s, flags=re.M).replace('= {\n', f'= {{\n  {n}: [{dim}],\n', 1)
    open(sizes, 'w').write(s)
