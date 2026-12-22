#!/usr/bin/env python3
"""그림 · 3D 모델 만들기 (2026-12-23 그래픽 전환). 이 PC 의 ComfyUI(127.0.0.1:8188)에 일을 시킨다 — 표준 라이브러리만.

  art.py img  <out.png> "<글>" [--ref a.png --ref b.png] [--w 1024 --h 1024 --seed 1]   FLUX.2 klein 4B (Apache 2.0)
  art.py mesh <in.png> <out.glb> [--faces 12000 --tex 2048 --res 1536 --seed 42]        TRELLIS.2 (MIT) → 줄인 면 + 노멀 · 가림 굽기

서버: ~/work/tools/ComfyUI/.venv/bin/python main.py --listen 127.0.0.1 --port 8188 --disable-api-nodes
"""
import argparse, json, os, shutil, sys, time, urllib.request, uuid

URL = os.environ.get('COMFY', 'http://127.0.0.1:8188')
OUT = os.path.expanduser(os.environ.get('COMFY_OUT', '~/store/data/bedorage-rpg/ai-out'))


def call(path, data=None, ctype='application/json'):
    req = urllib.request.Request(URL + path, data=data, headers={'Content-Type': ctype} if data else {})
    with urllib.request.urlopen(req) as r:
        return json.loads(r.read())


def upload(path):
    b = uuid.uuid4().hex
    name = f'{uuid.uuid4().hex[:8]}_{os.path.basename(path)}'
    body = (f'--{b}\r\nContent-Disposition: form-data; name="image"; filename="{name}"\r\nContent-Type: image/png\r\n\r\n').encode() + open(path, 'rb').read() + f'\r\n--{b}--\r\n'.encode()
    return call('/upload/image', body, f'multipart/form-data; boundary={b}')['name']


class Graph(dict):
    """노드를 더하면 (번호, 출력) 을 돌려준다"""

    def add(self, cls, **inputs):
        i = str(len(self) + 1)
        self[i] = {'class_type': cls, 'inputs': {k.replace('__', '.'): (list(v) if isinstance(v, tuple) else v) for k, v in inputs.items()}}
        return lambda slot=0: (i, slot)


def run(g):
    t = time.time()
    try:
        pid = call('/prompt', json.dumps({'prompt': g}).encode())['prompt_id']
    except urllib.error.HTTPError as e:
        sys.exit('거절: ' + e.read().decode()[:3000])
    while True:
        h = call(f'/history/{pid}').get(pid)
        if h and h['status'].get('completed'):
            break
        if h and h['status'].get('status_str') == 'error':
            sys.exit('실패: ' + json.dumps([m for m in h['status']['messages'] if m[0] == 'execution_error'], ensure_ascii=False)[:3000])
        time.sleep(0.5)
    files = []
    for o in h['outputs'].values():
        for v in o.values():
            if isinstance(v, list):
                files += [os.path.join(OUT, f.get('subfolder', ''), f['filename']) for f in v if isinstance(f, dict) and 'filename' in f and f.get('type') == 'output']
    print(f'{time.time() - t:.1f}s', *files, flush=True)
    return files


def img_graph(prompt, refs=(), w=1024, h=1024, seed=1, steps=4):
    g = Graph()
    unet = g.add('UNETLoader', unet_name='flux-2-klein-4b.safetensors', weight_dtype='default')
    clip = g.add('CLIPLoader', clip_name='qwen_3_4b.safetensors', type='flux2', device='default')
    vae = g.add('VAELoader', vae_name='flux2-vae.safetensors')
    pos = g.add('CLIPTextEncode', clip=clip(), text=prompt)
    neg = g.add('ConditioningZeroOut', conditioning=pos())
    for r in refs:
        im = g.add('ImageScaleToTotalPixels', image=g.add('LoadImage', image=upload(r))(), upscale_method='lanczos', megapixels=1.0, resolution_steps=1)
        lat = g.add('VAEEncode', pixels=im(), vae=vae())
        pos = g.add('ReferenceLatent', conditioning=pos(), latent=lat())
        neg = g.add('ReferenceLatent', conditioning=neg(), latent=lat())
    s = g.add('SamplerCustomAdvanced', noise=g.add('RandomNoise', noise_seed=seed)(), guider=g.add('CFGGuider', model=unet(), positive=pos(), negative=neg(), cfg=1.0)(),
              sampler=g.add('KSamplerSelect', sampler_name='euler')(), sigmas=g.add('Flux2Scheduler', steps=steps, width=w, height=h)(),
              latent_image=g.add('EmptyFlux2LatentImage', width=w, height=h, batch_size=1)())
    g.add('SaveImage', images=g.add('VAEDecode', samples=s(), vae=vae())(), filename_prefix='img/i')
    return g


def mesh_graph(image, faces=12000, tex=2048, res=1536, seed=42, remesh=768, fill=20.0):
    g = Graph()
    im = g.add('LoadImage', image=upload(image))
    mask = g.add('RemoveBackground', bg_removal_model=g.add('LoadBackgroundRemovalModel', bg_removal_name='birefnet.safetensors')(), image=im())
    crop = g.add('ImageCropToMask', images=im(), masks=mask(), width=1024, height=1024, pad_factor=1.0, grow_mask=0, background='#000000')
    cond = g.add('Trellis2Conditioning', clip_vision_model=g.add('CLIPVisionLoader', clip_name='dino_v3_vit_l.safetensors')(), image=crop())
    unet = g.add('UNETLoader', unet_name='trellis_2_int8_convrot.safetensors', weight_dtype='default')
    svae = g.add('VAELoader', vae_name='trellis_2_shape_vae_bf16.safetensors')
    tvae = g.add('VAELoader', vae_name='trellis_2_texture_vae_bf16.safetensors')
    m1 = g.add('ModelSamplingSD3', model=g.add('RescaleCFG', model=g.add('CFGOverride', model=unet(), cfg=1.0, start_percent=0.667, end_percent=1.0)(), multiplier=0.7)(), shift=5.0)
    m2 = g.add('RescaleCFG', model=g.add('CFGOverride', model=unet(), cfg=1.0, start_percent=0.769, end_percent=1.0)(), multiplier=0.5)
    ks = lambda m, c, lat, steps, cfg, sch='normal', sd=seed: g.add('KSampler', model=m, seed=sd, steps=steps, cfg=cfg, sampler_name='euler', scheduler=sch, positive=c(0), negative=c(1), latent_image=lat, denoise=1.0)
    st = ks(m1(), cond, g.add('EmptyTrellis2LatentStructure', batch_size=1)(), 12, 7.5)
    vox = g.add('VaeDecodeStructureTrellis2', samples=st(), vae=svae(), resolution='32')
    s1 = g.add('Trellis2ShapeStage', positive=cond(0), negative=cond(1), voxel=vox())
    l1 = ks(m2(), s1, s1(2), 20, 7.5)
    s2 = g.add('Trellis2UpsampleStage', positive=s1(0), negative=s1(1), shape_latent=l1(), vae=svae(), target_resolution=res)
    l2 = ks(m2(), s2, s2(2), 12, 7.5, 'simple')
    shape = g.add('VaeDecodeShapeTrellis', samples=l2(), vae=svae())
    s3 = g.add('Trellis2TextureStage', positive=s2(0), negative=s2(1), shape_latent=l2())
    l3 = ks(unet(), s3, s3(2), 12, 1.0)
    colors = g.add('VaeDecodeTextureTrellis', samples=l3(), vae=tvae(), shape_subdivides=shape(1))
    high = g.add('RemeshMesh', mesh=shape(0), resolution=remesh, sign_mode='solid', **{**SOLID, 'sign_mode__fill': fill}, band=1.0, project_back=0.0, fix_poles=False, smooth_iters=20, drop_small_components=0.01, precluster_max_verts=20000000)
    low = g.add('DecimateMesh', mesh=high(), target_face_count=faces, placement_mode='midpoint')
    uv = g.add('UnwrapMesh', mesh=g.add('MeshSmoothNormals', mesh=low(), crease_angle=180.0)(), segmenter='pec', resolution=tex, padding=2, weld_distance=0.0002)
    bake = g.add('BakeTextureFromVoxel', mesh=uv(), voxel_colors=colors(), texture_size=tex, reference_mesh=shape(0))
    nrm = g.add('BakeNormalMapFromMesh', low_poly=uv(), high_poly=high(), resolution=tex, cage_distance=0.05, ignore_backfaces=True)
    ao = g.add('BakeAmbientOcclusion', low_poly=uv(), high_poly=high(), resolution=1024, samples=64, max_distance=0.5, strength=1.0, bias=0.01)
    done = g.add('ApplyTextureToMesh', mesh=uv(), base_color=bake(0), metallic=bake(1), roughness=bake(2), occlusion=ao(), normal_map=nrm())
    g.add('SaveGLB', mesh=done(), filename_prefix='mesh/m')
    return g


# RemeshMesh 의 'solid' 가지가 받는 값 (동적 입력 — 이름 앞에 sign_mode.)
SOLID = {'sign_mode__fill': 20.0, 'sign_mode__qef': False}


def main():
    a = argparse.ArgumentParser()
    s = a.add_subparsers(dest='cmd', required=True)
    i = s.add_parser('img'); i.add_argument('out'); i.add_argument('prompt'); i.add_argument('--ref', action='append', default=[])
    i.add_argument('--w', type=int, default=1024); i.add_argument('--h', type=int, default=1024); i.add_argument('--seed', type=int, default=1)
    m = s.add_parser('mesh'); m.add_argument('image'); m.add_argument('out')
    m.add_argument('--faces', type=int, default=12000); m.add_argument('--tex', type=int, default=2048); m.add_argument('--res', type=int, default=1536); m.add_argument('--seed', type=int, default=42)
    m.add_argument('--remesh', type=int, default=768); m.add_argument('--fill', type=float, default=20.0)  # fill 이 작으면 큰 구멍도 메운다 — 속 빈 집은 벽이 얇은 두 겹이 돼 줄일 때 찢어진다
    o = a.parse_args()
    g = img_graph(o.prompt, o.ref, o.w, o.h, o.seed) if o.cmd == 'img' else mesh_graph(o.image, o.faces, o.tex, o.res, o.seed, o.remesh, o.fill)
    shutil.copyfile(run(g)[-1], o.out)


if __name__ == '__main__':
    main()
