"""바닥 재질 묶기: 재질 넷을 세로로 이어 붙인 그림 둘(색 · 노멀+높이)로 (2026-12-23 그래픽 전환).

  ~/work/tools/ComfyUI/.venv/bin/python tools/art/packground.py [묶음 이름]

입력: ~/store/data/bedorage-rpg/art-src/polyhaven/<이름>_{diff,nor_gl,disp,arm}.jpg (Poly Haven — CC0)
출력: public/hd/ground/<묶음>_c.webp (색 × 가림) · <묶음>_n.webp (노멀 x · y · 높이) — 셰이더는 src/render3d/hd/ground.ts
"""
import glob, os, sys
import numpy as np
from PIL import Image

SRC = os.path.expanduser('~/store/data/bedorage-rpg/art-src/polyhaven')
OUT = os.path.join(os.path.dirname(__file__), '..', '..', 'public', 'hd', 'ground')
S = 1024
# 묶음: (재질, 채도, 밝기, 색 곱) × 넷 — 순서는 바탕 · 풀 · 길 · 벽 곁 (ground.ts 의 섞기 지도 R · G · B · A)
SETS = {
    'd_fields': [('forest_ground_04', 0.8, 0.95, (1, 1, 1)), ('leafy_grass', 0.62, 0.72, (0.92, 1.0, 0.82)), ('monastery_stone_floor', 0.6, 1.3, (0.98, 1, 1.06)), ('dry_decay_leaves', 0.7, 0.72, (1, 0.96, 0.9))],
    'd_town': [('brown_mud_02', 0.7, 1.0, (1, 1, 1)), ('withered_grass', 0.7, 0.85, (1, 1, 0.92)), ('cobblestone_floor_08', 0.6, 1.15, (1, 1, 1.03)), ('dry_decay_leaves', 0.7, 0.8, (1, 0.96, 0.9))],
    'd_cave': [('rocky_terrain_02', 0.35, 0.8, (0.95, 1, 1.05)), ('gravel_floor_02', 0.4, 0.8, (0.95, 1, 1.05)), ('rocky_trail', 0.4, 0.95, (1, 1, 1)), ('rock_ground', 0.4, 0.7, (0.95, 1, 1.05))],
    'd_cathedral': [('medieval_blocks_05', 0.4, 1.0, (0.98, 1, 1.05)), ('stone_floor', 0.4, 0.85, (0.96, 1, 1.06)), ('old_mosaic_floor', 0.8, 0.95, (1, 0.98, 0.95)), ('rubble', 0.4, 0.8, (1, 1, 1))],
    'd_crypt': [('monastery_stone_floor', 0.4, 0.95, (0.92, 1, 1)), ('mossy_cobblestone', 0.6, 0.8, (0.9, 1, 0.95)), ('stone_floor', 0.35, 1.0, (0.95, 1, 1.02)), ('dirt', 0.5, 0.6, (1, 1, 1))],
    'd_butchery': [('worn_brick_floor', 0.6, 0.75, (1.08, 0.92, 0.88)), ('brown_mud', 0.8, 0.6, (1.2, 0.85, 0.8)), ('weathered_brown_planks', 0.7, 0.85, (1.05, 0.95, 0.9)), ('dirty_tiles', 0.4, 0.6, (1.1, 0.95, 0.9))],
    'd_forest': [('forrest_ground_01', 0.65, 0.75, (0.95, 1, 0.95)), ('mossy_rock', 0.7, 0.75, (0.9, 1, 0.88)), ('stony_dirt_path', 0.6, 0.9, (1, 1, 1)), ('roots', 0.6, 0.7, (1, 1, 0.95))],
    'd_swamp': [('brown_mud_leaves_01', 0.6, 0.75, (0.9, 1, 0.88)), ('forest_ground_06', 0.7, 0.7, (0.88, 1, 0.82)), ('muddy_tracks', 0.6, 0.8, (0.95, 1, 0.9)), ('moss_wood', 0.7, 0.65, (0.9, 1, 0.85))],
    'd_nest': [('red_dirt_mud_01', 0.8, 0.6, (1.05, 0.92, 0.75)), ('coral_mud_01', 0.6, 0.65, (1.15, 0.95, 0.7)), ('brown_mud', 0.8, 0.75, (1.15, 0.95, 0.7)), ('rock_ground', 0.6, 0.6, (1.15, 0.95, 0.75))],
    'd_sewer': [('mossy_brick_floor', 0.6, 0.75, (0.88, 1, 0.9)), ('concrete_moss', 0.6, 0.65, (0.88, 1, 0.88)), ('stone_floor', 0.4, 0.8, (0.92, 1, 0.95)), ('rubble', 0.4, 0.65, (0.92, 1, 0.92))],
    'd_ruins': [('sandstone_cracks', 0.55, 0.75, (1, 0.98, 0.95)), ('withered_grass', 0.6, 0.7, (1, 1, 0.9)), ('large_sandstone_blocks_01', 0.6, 0.85, (1, 0.98, 0.95)), ('rubble', 0.4, 0.75, (1.05, 1, 0.92))],
    'd_rite': [('slate_floor_02', 0.35, 0.75, (0.95, 0.95, 1.1)), ('volcanic_herringbone_01', 0.3, 0.85, (1.02, 0.95, 1.1)), ('patterned_slate_tiles', 0.4, 0.95, (1, 0.96, 1.1)), ('rubble', 0.3, 0.6, (1, 0.96, 1.08))],
    'd_archive': [('old_wood_floor', 0.65, 0.7, (1.05, 0.97, 0.9)), ('dirty_carpet', 0.9, 0.7, (1.35, 0.7, 0.65)), ('herringbone_parquet', 0.65, 0.75, (1.05, 0.95, 0.88)), ('dark_wooden_planks', 0.6, 0.75, (1.05, 0.97, 0.9))],
    'd_ward': [('dirty_tiles', 0.4, 0.8, (0.94, 1, 1)), ('damaged_concrete_floor', 0.4, 0.75, (0.94, 1, 1)), ('old_linoleum_flooring_01', 0.5, 0.8, (0.92, 1, 0.98)), ('cracked_concrete', 0.4, 0.65, (0.95, 1, 1))],
    'd_hell': [('burned_ground_01', 0.5, 0.6, (1.1, 0.92, 0.88)), ('dark_rock', 0.4, 0.75, (1.1, 0.95, 0.92)), ('volcanic_herringbone_01', 0.35, 0.95, (1.08, 0.95, 0.93)), ('rock_boulder_cracked', 0.35, 0.45, (1.12, 0.93, 0.9))],
    # ☀ (재질, 채도, 밝기, 색 곱, 대비) 또는 (재질, 'to', 0, 평균색, 대비) — 평균색에 맞춰 다시 칠한다
    'b_fields': [('k_grass', 0.72, 1.35, (1.05, 1.0, 0.8), 0.55), ('k_clover', 0.75, 1.35, (1, 1, 0.9), 0.65), ('hexagonal_concrete_paving', 'to', 0, (0.93, 0.84, 0.68), 0.8), ('playground_sand', 'to', 0, (0.92, 0.77, 0.5), 0.8)],
    'b_town': [('k_grass', 0.68, 1.4, (1.05, 1.0, 0.85), 0.5), ('k_clover', 0.7, 1.4, (1, 1, 0.95), 0.6), ('hexagonal_concrete_paving', 'to', 0, (0.96, 0.82, 0.78), 0.8), ('k_pebble', 0.8, 1.0, (1, 1, 1), 0.6)],
    'b_sand': [('playground_sand', 'to', 0, (0.94, 0.79, 0.52), 0.9), ('sand_01', 'to', 0, (0.96, 0.84, 0.6), 0.6), ('k_plank', 0.9, 1.0, (1, 0.97, 0.92), 0.9), ('k_pebble', 0.8, 0.98, (1, 1, 1), 0.6)],
    'b_gym': [('laminate_floor_02', 'to', 0, (0.9, 0.68, 0.42), 0.9), ('rubberized_track', 'to', 0, (0.42, 0.62, 0.9), 0.7), ('rubberized_track', 'to', 0, (0.93, 0.52, 0.46), 0.7), ('k_foam', 0.8, 0.95, (1, 1, 1), 0.7)],
    'b_store': [('k_foam', 0.75, 0.95, (1, 1, 1), 0.65), ('k_confetti', 0.8, 1.05, (1, 1, 1), 0.9), ('k_plank', 0.85, 0.98, (1, 0.97, 0.94), 0.9), ('k_confetti', 0.8, 0.85, (1, 0.95, 1), 0.9)],
    'b_yard': [('playground_sand', 'to', 0, (0.92, 0.72, 0.48), 0.85), ('k_grass', 0.7, 1.35, (1.05, 1.0, 0.8), 0.55), ('large_square_pattern_01', 'to', 0, (0.94, 0.83, 0.68), 0.9), ('k_clover', 0.75, 1.3, (1, 1, 0.9), 0.65)],
    'b_candy': [('k_candygrass', 0.85, 0.97, (1, 1, 1), 0.5), ('k_frost', 0.9, 0.98, (1, 1, 1), 0.8), ('k_cookie', 0.85, 1.05, (1, 0.98, 0.95), 0.8), ('k_biscuit', 0.85, 1.0, (1, 0.98, 0.95), 0.8)],
    'b_jelly': [('k_jelly', 0.6, 1.55, (0.95, 1.0, 1.0), 0.8), ('k_frost', 0.9, 0.98, (1, 1, 1), 0.8), ('k_biscuit', 0.85, 1.0, (1, 0.98, 0.95), 0.8), ('k_candygrass', 0.85, 0.95, (0.95, 0.95, 1.1), 0.5)],
    'b_choco': [('k_choco', 0.9, 2.3, (1, 0.95, 0.9), 0.6), ('k_cookie', 0.85, 1.0, (1, 0.98, 0.95), 0.8), ('k_biscuit', 0.85, 1.0, (1, 0.98, 0.95), 0.8), ('k_frost', 0.9, 0.96, (1, 0.96, 0.94), 0.8)],
    'b_honey': [('k_honey', 0.8, 1.05, (1, 1, 1), 0.6), ('k_cookie', 0.85, 1.05, (1.02, 0.98, 0.85), 0.7), ('k_plank', 0.9, 1.0, (1, 0.96, 0.85), 0.9), ('k_biscuit', 0.85, 0.98, (1, 0.96, 0.85), 0.8)],
    'b_pool': [('k_water', 0.75, 1.0, (1, 1, 1.03), 0.8), ('marble_tiles', 'to', 0, (0.72, 0.9, 0.95), 0.6), ('long_white_tiles', 'to', 0, (0.95, 0.95, 0.93), 0.9), ('k_pebble', 0.7, 0.98, (0.96, 1, 1), 0.6)],
    'b_alley': [('concrete_pavers_02', 'to', 0, (0.9, 0.76, 0.62), 0.8), ('k_grass', 0.7, 1.35, (1.05, 1.0, 0.8), 0.55), ('hexagonal_concrete_paving', 'to', 0, (0.95, 0.88, 0.74), 0.8), ('k_pebble', 0.8, 0.98, (1, 1, 1), 0.6)],
    'b_glass': [('large_square_pattern_01', 'to', 0, (0.68, 0.84, 0.95), 0.7), ('k_confetti', 0.8, 1.1, (0.95, 1, 1.05), 0.9), ('floor_tiles_06', 'to', 0, (0.88, 0.84, 0.97), 0.6), ('k_stars', 0.6, 2.0, (1, 1, 1), 0.7)],
    'b_class': [('wood_floor', 'to', 0, (0.9, 0.68, 0.45), 0.9), ('k_stars', 0.6, 1.9, (1, 1, 1), 0.7), ('k_plank', 0.9, 0.98, (1, 0.96, 0.9), 0.9), ('k_foam', 0.8, 0.95, (1, 1, 1), 0.7)],
    'b_fest': [('k_night', 0.75, 1.1, (1.02, 1, 1), 0.8), ('k_confetti', 0.8, 1.05, (1.05, 0.95, 1), 0.9), ('hexagonal_concrete_paving', 'to', 0, (0.96, 0.8, 0.74), 0.8), ('k_candygrass', 0.8, 0.95, (1, 0.98, 1), 0.5)],
    'b_ball': [('k_foam', 0.75, 0.96, (0.95, 1, 1.03), 0.6), ('k_confetti', 0.8, 1.08, (0.92, 1, 1.06), 0.9), ('rubberized_track', 'to', 0, (0.95, 0.75, 0.45), 0.7), ('k_pebble', 0.8, 0.98, (1, 1, 1), 0.7)],
    'b_mirror': [('floor_tiles_06', 'to', 0, (0.86, 0.82, 0.96), 0.7), ('k_confetti', 0.8, 1.1, (1, 1, 1), 0.9), ('marble_01', 'to', 0, (0.97, 0.9, 0.88), 0.7), ('k_stars', 0.6, 1.9, (1, 1, 1), 0.7)],
    'b_castle': [('marble_01', 'to', 0, (0.96, 0.9, 0.83), 0.7), ('marble_tiles', 'to', 0, (0.95, 0.76, 0.82), 0.6), ('rubberized_track', 'to', 0, (0.9, 0.38, 0.5), 0.7), ('k_confetti', 0.8, 1.05, (1.05, 0.95, 1), 0.9)],
}
# 벽: 이름 → (재질, 채도, 밝기, 색 곱) — public/hd/wall/<이름>_{c,n}.webp
WALLS = {
    'd_gothic': ('castle_brick_07', 0.4, 1.0, (0.96, 1, 1.06)), 'd_crypt': ('mossy_stone_wall', 0.5, 0.85, (0.92, 1, 1)), 'd_brick': ('dark_brick_wall', 0.6, 1.0, (1.08, 0.95, 0.9)),
    'd_sewer': ('castle_brick_broken_06', 0.5, 0.8, (0.88, 1, 0.92)), 'd_sand': ('medieval_wall_02', 0.5, 0.9, (1.04, 1, 0.93)), 'd_slate': ('castle_wall_slates', 0.35, 0.8, (1, 0.95, 1.12)),
    'd_wood': ('dark_wooden_planks', 0.6, 0.9, (1.05, 0.97, 0.9)), 'd_plaster': ('damaged_plaster', 0.4, 0.8, (0.92, 1, 0.98)), 'd_rock': ('rock_boulder_cracked', 0.35, 0.8, (1, 1, 1.02)),
    'd_cap': ('medieval_blocks_03', 0.35, 0.85, (1, 1, 1.03)), 'd_palace': ('rustic_stone_wall', 0.35, 0.6, (1.12, 0.93, 0.9)),
    # ☀ 흰 바탕으로 만들어 두고 색은 쓰는 쪽(MasonLook.color)에서 입힌다
    'b_plaster': ('white_plaster_02', 'to', 0, (0.96, 0.95, 0.93), 0.7), 'b_brick': ('painted_brick', 'to', 0, (0.95, 0.94, 0.92), 0.8), 'b_stone': ('white_sandstone_bricks', 'to', 0, (0.95, 0.93, 0.9), 0.8),
    'b_plank': ('k_plank', 'to', 0, (0.96, 0.92, 0.86), 0.9), 'b_tile': ('long_white_tiles', 'to', 0, (0.96, 0.97, 0.97), 0.9), 'b_foam': ('k_foam', 0.75, 0.98, (1, 1, 1), 0.7),
    'b_biscuit': ('k_biscuit', 0.85, 1.05, (1, 0.98, 0.95), 0.8), 'b_marble': ('marble_01', 'to', 0, (0.97, 0.95, 0.93), 0.7),
}


def one(name, sat, val, tint, con=1.0):
    c = np.asarray(Image.open(f'{SRC}/{name}_diff.jpg').convert('RGB').resize((S, S), Image.LANCZOS), np.float32) / 255
    n = np.asarray(Image.open(f'{SRC}/{name}_nor_gl.jpg').convert('RGB').resize((S, S), Image.LANCZOS), np.float32) / 255
    h = np.asarray(Image.open(f'{SRC}/{name}_disp.jpg').convert('L').resize((S, S), Image.LANCZOS), np.float32) / 255
    ao = np.asarray(Image.open(f'{SRC}/{name}_arm.jpg').convert('RGB').resize((S, S), Image.LANCZOS), np.float32)[..., 0:1] / 255
    lo, hi = np.percentile(h, 1), np.percentile(h, 99)
    h = np.clip((h - lo) / max(hi - lo, 1e-3), 0, 1)
    l = (c @ np.array([0.2126, 0.7152, 0.0722], np.float32))[..., None]
    if sat == 'to':  # 밝기 결만 남기고 평균색을 갈아 끼운다
        c = np.array(tint, np.float32) * (1 + (l / l.mean() - 1) * con) + (c - l) * 0.25
    else:
        c = (l + (c - l) * sat) * val * np.array(tint, np.float32)
        c = c.mean((0, 1)) + (c - c.mean((0, 1))) * con
    c = np.clip(c * (0.35 + 0.65 * ao), 0, 1)
    return c, np.dstack([n[..., 0], n[..., 1], h])


for k, layers in SETS.items():
    if len(sys.argv) > 1 and not any(k.startswith(a) for a in sys.argv[1:]):
        continue
    os.makedirs(OUT, exist_ok=True)
    cs, ns = zip(*[one(*l) for l in layers])
    for a, t, q in ((cs, 'c', 82), (ns, 'n', 88)):
        f = f'{OUT}/{k}_{t}.webp'
        Image.fromarray((np.vstack(a) * 255 + 0.5).astype(np.uint8)).save(f, quality=q, method=6)
        print(f, os.path.getsize(f) // 1024, 'KB')
os.makedirs(f'{OUT}/../wall', exist_ok=True)
for k, l in WALLS.items():
    if len(sys.argv) > 1 and not any(k.startswith(a) for a in sys.argv[1:]):
        continue
    for a, t, q in zip(one(*l), 'cn', (82, 88)):
        if t == 'n':  # 높이 자리에 노멀 z
            v = a[..., :2] * 2 - 1
            a = np.dstack([a[..., :2], np.sqrt(np.clip(1 - (v ** 2).sum(-1), 0, 1)) * 0.5 + 0.5])
        f = f'{OUT}/../wall/{k}_{t}.webp'
        Image.fromarray((a * 255 + 0.5).astype(np.uint8)).save(f, quality=q, method=6)
        print(f, os.path.getsize(f) // 1024, 'KB')

# 미니맵 바탕색: 층마다 평균색 (splat.ts drawMap)
rows = []
for f in sorted(glob.glob(f'{OUT}/*_c.webp')):
    a = np.asarray(Image.open(f).convert('RGB'), np.float32)
    rows.append(f"  {os.path.basename(f)[:-7]}: [{', '.join(str(int(v)) for l in np.split(a, 4) for v in l.mean((0, 1)))}],")
open('src/render3d/hd/groundTint.ts', 'w').write('// tools/art/packground.py 가 만든다 — 땅 재질 넷의 평균색 (rgb x 4)\nexport const GROUND_TINT: Record<string, readonly number[]> = {\n' + '\n'.join(rows) + '\n}\n')
