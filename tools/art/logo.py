"""게임 이름 그림 (진짜 입체 글자): blender -b -P tools/art/logo.py -- <d|b> <out.png>   → 여백을 자르고 가로 1100 으로 줄여 public/hd/ui/logo_<d|b>.webp
글꼴 = 나눔 (OFL). 🌙 = 닳은 금 + 녹아 빛나는 '알' · ☀ = 부풀린 사탕 글자 + 자두색 테"""
import bpy, math, sys
kind, out = sys.argv[sys.argv.index('--') + 1:][:2]; dark = kind == 'd'
N = '/usr/share/fonts/truetype/nanum/'; FONT = N + ('NanumMyeongjoBold.ttf' if dark else 'NanumSquareRoundB.ttf')
bpy.ops.wm.read_factory_settings(use_empty=True); S = bpy.context.scene; font = bpy.data.fonts.load(FONT)


def mat(name, base, metal, rough, emit=None, coat=0.0, wear=False):
    m = bpy.data.materials.new(name); m.use_nodes = True; t = m.node_tree; n = t.nodes; b = n['Principled BSDF']; L = t.links.new
    b.inputs['Base Color'].default_value = (*base, 1); b.inputs['Metallic'].default_value = metal; b.inputs['Roughness'].default_value = rough; b.inputs['Coat Weight'].default_value = coat
    co = n.new('ShaderNodeTexCoord')
    if wear:  # 얼룩진 빛깔 · 긁힘 · 금 간 자리
        no = n.new('ShaderNodeTexNoise'); no.inputs['Scale'].default_value = 7; no.inputs['Detail'].default_value = 12; L(co.outputs['Object'], no.inputs['Vector'])
        r = n.new('ShaderNodeValToRGB'); r.color_ramp.elements[0].position = 0.38; r.color_ramp.elements[1].position = 0.62; r.color_ramp.elements[0].color = (*[c * 0.5 for c in base], 1); r.color_ramp.elements[1].color = (*base, 1)
        L(no.outputs['Fac'], r.inputs['Fac']); L(r.outputs['Color'], b.inputs['Base Color'])
        mr = n.new('ShaderNodeMapRange'); mr.inputs['To Min'].default_value = 0.42; mr.inputs['To Max'].default_value = 0.18; L(no.outputs['Fac'], mr.inputs['Value']); L(mr.outputs['Result'], b.inputs['Roughness'])
        v = n.new('ShaderNodeTexVoronoi'); v.feature = 'DISTANCE_TO_EDGE'; v.inputs['Scale'].default_value = 2.6; v.inputs['Randomness'].default_value = 1
        mix = n.new('ShaderNodeVectorMath'); mix.operation = 'MULTIPLY_ADD'; mix.inputs[1].default_value = (0.25, 0.25, 0.25); L(no.outputs['Color'], mix.inputs[0]); L(co.outputs['Object'], mix.inputs[2]); L(mix.outputs['Vector'], v.inputs['Vector'])
        c = n.new('ShaderNodeMapRange'); c.inputs['From Max'].default_value = 0.022; L(v.outputs['Distance'], c.inputs['Value'])
        bp = n.new('ShaderNodeBump'); bp.inputs['Strength'].default_value = 0.8; bp.inputs['Distance'].default_value = 0.03; L(c.outputs['Result'], bp.inputs['Height'])
        b2 = n.new('ShaderNodeBump'); b2.inputs['Strength'].default_value = 0.16; b2.inputs['Distance'].default_value = 0.03; L(no.outputs['Fac'], b2.inputs['Height']); L(bp.outputs['Normal'], b2.inputs['Normal']); L(b2.outputs['Normal'], b.inputs['Normal'])
        if emit:  # 금 간 틈으로 녹은 빛
            e = n.new('ShaderNodeMapRange'); e.inputs['From Max'].default_value = 0.05; e.inputs['To Min'].default_value = 2.6; e.inputs['To Max'].default_value = 0.22; L(v.outputs['Distance'], e.inputs['Value'])
            b.inputs['Emission Color'].default_value = (*emit, 1); L(e.outputs['Result'], b.inputs['Emission Strength'])
    return m


def text(t, x, size, m, z=0.0, fat=0.0, depth=0.16, bevel=0.035):
    c = bpy.data.curves.new(t, 'FONT'); c.body = t; c.font = font; c.size = size; c.offset = fat; c.extrude = depth; c.bevel_depth = bevel; c.bevel_resolution = 5 if not dark else 2; c.resolution_u = 24
    o = bpy.data.objects.new(t, c); S.collection.objects.link(o); o.location = (x, 0, z); c.materials.append(m); bpy.context.view_layer.update(); return o, o.dimensions.x


gold = mat('gold', (1.0, 0.68, 0.25), 1, 0.3, wear=True); yolk = mat('yolk', (1.0, 0.26, 0.02), 0.3, 0.3, emit=(1.0, 0.27, 0.02), wear=True)
milk = mat('milk', (0.95, 0.8, 0.86), 0, 0.22, coat=1); egg = mat('egg', (1.0, 0.42, 0.02), 0, 0.15, coat=1); plum = mat('plum', (0.11, 0.025, 0.17), 0, 0.35, coat=0.5)
x = 0
for t, size, gap in [('배도라지', 1.0, 0), ('알', 1.42, 0.2), ('PG', 0.82, 0.08)]:
    x += gap; y = t == '알'
    _, w = text(t, x, size, (yolk if y else gold) if dark else (egg if y else milk), fat=-0.007 if dark else -0.022, bevel=0.026 if dark else 0.04)
    if not dark: text(t, x, size, plum, z=-0.16, fat=0.03, depth=0.1, bevel=0.035)
    x += w
W, H = 2400, 720
cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam')); S.collection.objects.link(cam); S.camera = cam
cam.data.lens = 85; cam.location = (x / 2, -1.7, 13.9 * x / 5.6); cam.rotation_euler = (math.atan2(2.12, cam.location.z), 0, 0)


def area(loc, rot, size, power, col):
    l = bpy.data.lights.new('a', 'AREA'); l.size = size; l.energy = power; l.color = col; o = bpy.data.objects.new('a', l); o.location = loc; o.rotation_euler = rot; S.collection.objects.link(o)


area((x / 2, 5, 4), (math.radians(-50), 0, 0), 6, 1500 if dark else 200, (1, 0.93, 0.82) if dark else (1, 1, 1)); area((-3, -3, 5), (math.radians(30), math.radians(-35), 0), 3, 500 if dark else 110, (1, 0.8, 0.55) if dark else (1, 0.85, 0.95)); area((x + 3, -2, 4), (math.radians(25), math.radians(40), 0), 3, 420 if dark else 90, (0.45, 0.6, 1) if dark else (0.9, 0.92, 1))
w = bpy.data.worlds.new('w'); S.world = w; w.use_nodes = True; nt = w.node_tree; bg = nt.nodes['Background']; g = nt.nodes.new('ShaderNodeTexGradient'); tc = nt.nodes.new('ShaderNodeTexCoord'); mp = nt.nodes.new('ShaderNodeMapping'); mp.inputs['Rotation'].default_value = (0, 0, math.radians(90)); rr = nt.nodes.new('ShaderNodeValToRGB')
for p, c in ([(0.4, (0.01, 0.01, 0.015, 1)), (0.52, (0.5, 0.42, 0.34, 1)), (0.6, (0.05, 0.05, 0.07, 1)), (0.85, (1, 0.9, 0.75, 1))] if dark else [(0.4, (0.55, 0.45, 0.6, 1)), (0.6, (0.9, 0.85, 0.95, 1)), (0.8, (1, 1, 1, 1))]):
    e = rr.color_ramp.elements.new(p); e.color = c
nt.links.new(tc.outputs['Generated'], mp.inputs['Vector']); nt.links.new(mp.outputs['Vector'], g.inputs['Vector']); nt.links.new(g.outputs['Fac'], rr.inputs['Fac']); nt.links.new(rr.outputs['Color'], bg.inputs['Color']); bg.inputs['Strength'].default_value = 1.3 if dark else 0.5
S.render.engine = 'CYCLES'; S.cycles.device = 'CPU'; S.cycles.samples = 160; S.cycles.use_denoising = True; S.render.film_transparent = True; S.render.resolution_x, S.render.resolution_y = W, H; S.view_settings.view_transform = 'Standard'; S.view_settings.exposure = 0.55 if dark else 0.75
S.render.image_settings.file_format = 'PNG'; S.render.image_settings.color_mode = 'RGBA'; S.render.filepath = out; bpy.ops.render.render(write_still=True)
