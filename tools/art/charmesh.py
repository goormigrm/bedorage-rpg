#!/usr/bin/env python3
"""캐릭터 몸(계란) 모형: 고른 그림(chars.json 의 seed) → 3D → public/hd/char/<이름>.glb + src/render3d/hd/charSizes.ts
  charmesh.py [이름…] [--pack]   크기는 chars.json 의 h (칸 — 머리카락까지)"""
import json, os, re, subprocess, sys
HERE = os.path.dirname(os.path.abspath(__file__)); ROOT = os.path.dirname(os.path.dirname(HERE))
SRC = os.path.expanduser('~/store/data/bedorage-rpg/art-src/char'); OUT = f'{ROOT}/public/hd/char'; TS = f'{ROOT}/src/render3d/hd/charSizes.ts'
C = json.load(open(f'{HERE}/chars.json'))
os.makedirs(OUT, exist_ok=True)
for n in [a for a in sys.argv[1:] if not a.startswith('--')] or list(C):
    c = C[n]; raw, glb = f'{SRC}/{n}.glb', f'{OUT}/{n}.glb'
    if not os.path.exists(raw):
        subprocess.run([sys.executable, f'{HERE}/art.py', 'mesh', f'{SRC}/{n}_{c["seed"]}.png', raw, '--faces', '12000', '--tex', '2048', '--res', str(c.get('res', 1024))])
        if not os.path.exists(raw): print('실패', n, flush=True); continue
    elif os.path.exists(glb) and '--pack' not in sys.argv: continue
    r = subprocess.run(['node', f'{HERE}/pack.mjs', raw, glb, '--h', str(c['h']), '--tex', '1024', '--yaw', str(c.get('yaw', 0)), '--prof', '1', *(['--base', f'{SRC}/{n}_base.png'] if os.path.exists(f'{SRC}/{n}_base.png') else [])], check=True, capture_output=True, text=True).stdout
    print(r.splitlines()[0], flush=True)
    s = open(TS).read()
    s = re.sub(rf'^  {n}: .*\n', '', s, flags=re.M)
    open(TS, 'w').write(s.replace('= {\n', f'= {{\n  {n}: {{ s: [{re.search(r"\[(.*?)\]", r)[1]}], r: {re.search(r"PROF (.*)", r)[1]} }},\n', 1))
