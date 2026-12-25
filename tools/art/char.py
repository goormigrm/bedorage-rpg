#!/usr/bin/env python3
"""캐릭터(계란) 그림: char.py [이름…] [--seed n] [--out 폴더]. 글은 chars.json — 게임 속 생김새(색 · 머리 · 옷)만 적는다. 실제 이름 · 사진은 쓰지 않는다"""
import json, os, subprocess, sys
HERE = os.path.dirname(os.path.abspath(__file__))
D = os.path.expanduser('~/store/data/bedorage-rpg/art-src/char')
STYLE = 'Character design of a cute egg-shaped mascot hero: the head and body are one single smooth egg, {}. High-end stylized 3D animated movie character, collectible designer vinyl toy, simple bold appealing cartoon face with {}, clean sculpted shapes, thick chunky sculpted hair clumps, soft skin with subtle subsurface scattering, real fabric clothes with stitching. The clothes are painted tightly around the lower part of the egg like a smooth sleeveless wrap and cover the entire bottom of the egg, no bare skin below the clothes. No sleeves, no arms, no hands, no legs, no feet: only one smooth egg, floating. Front view, centered, whole egg visible, plain light grey background, soft even studio lighting, no text.'
a = sys.argv[1:]
seed = a[a.index('--seed') + 1] if '--seed' in a else None
names = [x for i, x in enumerate(a) if not x.startswith('--') and (i == 0 or a[i - 1] != '--seed')]
C = json.load(open(f'{HERE}/chars.json'))
os.makedirs(D, exist_ok=True)
for n in names or C:
    s = seed or str(C[n]['seed'])
    subprocess.run([sys.executable, f'{HERE}/art.py', 'img', f'{D}/{n}_{s}.png', STYLE.format(C[n]['p'], C[n].get('eyes', 'big glossy eyes')), '--seed', s], check=True)
