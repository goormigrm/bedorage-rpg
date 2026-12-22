#!/usr/bin/env python3
"""괴물: 있던 모형의 기본 자세 그림 → 새 그림(같은 자세) → 3D → 있던 뼈대에 입혀 public/hd/mon/<이름>.glb (동작은 그대로)
  monster.py img|mesh|rig [이름…]     목록 · 글 · 고른 씨앗 = monsters.json (rig = 뼈대를 빌리는 괴물 파일, 없으면 제 이름 · noref = 옛 그림을 바탕으로 쓰지 않는다)"""
import json, os, subprocess, sys
HERE = os.path.dirname(os.path.abspath(__file__)); ROOT = os.path.dirname(os.path.dirname(HERE))
SRC = os.path.expanduser('~/store/data/bedorage-rpg/art-src/mon'); OUT = f'{ROOT}/public/hd/mon'; RIG = os.path.expanduser('~/store/data/bedorage-rpg/art-src/rig')
M = json.load(open(f'{HERE}/monsters.json'))
KEEP = ' Keep exactly the same pose, the same camera angle, the same limb positions, the same framing and the same overall silhouette and proportions as the input image. '
BRIGHT = 'Premium stylized 3D character from a modern animated family film, appealing big round expressive eyes with large pupils and highlights, rich tactile materials with fine surface detail, clean readable shapes, even soft studio lighting, no cast shadow, plain light gray background, full body visible, no text.'
DARK = 'AAA dark fantasy action RPG enemy, hand-sculpted high detail, realistic PBR materials, crisp readable shapes, well lit with even soft studio lighting, no cast shadow, plain light gray background, full body visible, no text.'
cmd, names = sys.argv[1], sys.argv[2:] or list(M)
os.makedirs(OUT, exist_ok=True)
for n in names:
    c = M[n]; ref = f'{SRC}/{c.get("rig", n)}_ref.png'; img = f'{SRC}/{n}_{c["seed"]}.png'; raw = f'{SRC}/{n}.glb'
    if cmd == 'img' and not os.path.exists(img):
        subprocess.run([sys.executable, f'{HERE}/art.py', 'img', img, (c['p'][0].upper() + c['p'][1:] + '. One single round body without arms or legs, front view, centered. ' if c.get('noref') else f'Redesign this {"creature" if c.get("dark") else "character"} as {c["p"]}.{KEEP}') + (DARK if c.get('dark') else BRIGHT), *([] if c.get('noref') else ['--ref', ref]), '--seed', str(c['seed'])])
    if cmd == 'mesh' and not os.path.exists(raw):
        if subprocess.run([sys.executable, f'{HERE}/art.py', 'mesh', img, raw, '--faces', str(c.get('faces', 9000)), '--tex', '2048', '--res', '1024']).returncode: print('실패', n, flush=True)
    if cmd in ('mesh', 'rig') and os.path.exists(raw):
        a = ['--turn', str(c['turn'])] if 'turn' in c else []
        subprocess.run(['node', f'{HERE}/rig.mjs', f'{RIG}/{c.get("rig", n)}.glb', raw, f'{OUT}/{n}.glb', *a])
