#!/usr/bin/env python3
"""소리 만들기 (2026-12-23 그래픽 · 소리 전환): audio.json 의 글 → 이 PC 의 ComfyUI → D: art-src/audio/<이름>_<시드>.flac → public/music · public/sfx
  audio.py gen [이름…] [--takes 3]     음악 = ACE-Step 1.5(MIT) · 효과음 = Stable Audio 3(Stability AI Community License)
  audio.py pack [이름…]                글과 가장 맞는 것(CLAP 점수)을 골라 다듬는다: 앞뒤 자르기 · 크기 맞추기 · 되풀이 이음새
ComfyUI venv 의 파이썬으로 (numpy · scipy · transformers)"""
import json, os, shutil, subprocess, sys
import numpy as np
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import art
HERE = os.path.dirname(os.path.abspath(__file__)); ROOT = os.path.dirname(os.path.dirname(HERE))
SRC = os.path.expanduser('~/store/data/bedorage-rpg/art-src/audio'); SR = 44100
J = json.load(open(f'{HERE}/audio.json'))


def music(tags, bpm, key, sec, seed):
    g = art.Graph(); clip = g.add('DualCLIPLoader', clip_name1='qwen_0.6b_ace15.safetensors', clip_name2='qwen_4b_ace15.safetensors', type='ace', device='default')
    pos = g.add('TextEncodeAceStepAudio1.5', clip=clip(), tags=tags, lyrics='[Instrumental]', seed=seed, bpm=bpm, duration=float(sec), timesignature='4', language='en', keyscale=key, generate_audio_codes=True, cfg_scale=2.0, temperature=0.85, top_p=0.9, top_k=0, min_p=0.0)
    model = g.add('ModelSamplingAuraFlow', model=g.add('UNETLoader', unet_name='acestep_v1.5_turbo.safetensors', weight_dtype='default')(), shift=3.0)
    s = g.add('KSampler', model=model(), seed=seed, steps=8, cfg=1.0, sampler_name='euler', scheduler='simple', positive=pos(), negative=g.add('ConditioningZeroOut', conditioning=pos())(), latent_image=g.add('EmptyAceStep1.5LatentAudio', seconds=float(sec), batch_size=1)(), denoise=1.0)
    g.add('SaveAudio', audio=g.add('VAEDecodeAudio', samples=s(), vae=g.add('VAELoader', vae_name='ace_1.5_vae.safetensors')())(), filename_prefix='audio/m'); return g


def effect(text, sec, seed):
    g = art.Graph(); ck = g.add('CheckpointLoaderSimple', ckpt_name='stable_audio_3_medium.safetensors'); clip = g.add('CLIPLoader', clip_name='t5gemma_b_b_ul2.safetensors', type='stable_audio', device='default')
    s = g.add('KSampler', model=ck(0), seed=seed, steps=8, cfg=1.0, sampler_name='lcm', scheduler='simple', positive=g.add('CLIPTextEncode', clip=clip(), text=text)(), negative=g.add('CLIPTextEncode', clip=clip(), text='')(), latent_image=g.add('EmptyLatentAudio', seconds=float(sec), batch_size=1)(), denoise=1.0)
    g.add('SaveAudio', audio=g.add('VAEDecodeAudio', samples=s(), vae=ck(2))(), filename_prefix='audio/s'); return g


def load(p, ch=2):
    raw = subprocess.run(['ffmpeg', '-v', 'error', '-i', p, '-f', 'f32le', '-ac', str(ch), '-ar', str(SR), '-'], capture_output=True, check=True).stdout
    return np.frombuffer(raw, np.float32).reshape(-1, ch).copy()


def save(a, p, q):
    os.makedirs(os.path.dirname(p), exist_ok=True)
    subprocess.run(['ffmpeg', '-v', 'error', '-y', '-f', 'f32le', '-ac', str(a.shape[1]), '-ar', str(SR), '-i', '-', '-c:a', 'libvorbis', '-q:a', str(q), p], input=a.astype(np.float32).tobytes(), check=True)


def loud(a, win=0.4):
    """K 가중에 가까운 크기(dB) — 가장 큰 win 초"""
    from scipy.signal import butter, sosfilt
    m = sosfilt(butter(2, 100, 'high', fs=SR, output='sos'), a.mean(1)); n = max(1, min(len(m), int(SR * win))); c = np.concatenate([[0], np.cumsum(m * m)]); e = (c[n:] - c[:-n]) / n; return 10 * np.log10(e.max() + 1e-12)


_clap = None
def score(paths, text):
    """글과 소리가 얼마나 맞나 (CLAP)"""
    global _clap
    import torch; from transformers import ClapModel, ClapProcessor
    if _clap is None: _clap = (ClapModel.from_pretrained('laion/larger_clap_general').eval(), ClapProcessor.from_pretrained('laion/larger_clap_general'))
    m, p = _clap; out = []
    for f in paths:
        raw = subprocess.run(['ffmpeg', '-v', 'error', '-i', f, '-f', 'f32le', '-ac', '1', '-ar', '48000', '-'], capture_output=True, check=True).stdout; a = np.frombuffer(raw, np.float32)
        segs = [a[i:i + 480000] for i in range(0, max(1, len(a) - 240000), 480000)] if len(a) > 480000 else [a]
        with torch.no_grad():
            r = m(**p(text=[text], audio=segs, sampling_rate=48000, return_tensors='pt', padding=True)); out.append(float(r.logits_per_audio.mean()) / float(m.logit_scale_a.exp()))
    return out


def punch(a, once):
    """때리는 소리는 첫머리가 가장 커야 한다 (once = 한 발만 — 뒤에 또 터지면 깎는다)"""
    e = np.abs(trim(a)).max(1); n = 441; e = e[:len(e) // n * n].reshape(-1, n).max(1); pk = e.max() + 1e-9
    return 0.12 * e[:7].max() / pk + (0.12 * (1 - (e[30:].max() if len(e) > 30 else 0) / pk) if once else 0)


def trim(a, lead=0.003, floor=-46):
    e = np.abs(a).max(1); pk = e.max() + 1e-9; on = np.argmax(e > pk * 0.06); a = a[max(0, on - int(SR * lead)):]
    e = np.convolve(np.abs(a).max(1), np.ones(441) / 441, 'same'); last = np.nonzero(e > pk * 10 ** (floor / 20))[0]; a = a[:min(len(a), (last[-1] if len(last) else len(a)) + 800)]
    f = min(len(a) // 3, int(SR * 0.06)); a[-f:] *= np.linspace(1, 0, f)[:, None]; return a


def loop(a, x):
    """끝 x 초를 앞에 겹쳐 이음새 없이 돈다 (같은 크기로 엇바꾸기)"""
    n = int(SR * x); t = np.linspace(0, np.pi / 2, n)[:, None]; b = a[:-n].copy(); b[:n] = a[:n] * np.sin(t) + a[-n:] * np.cos(t); return b


def solid(a):
    """앞뒤의 조용한 곳(서서히 커짐 · 사라짐)을 빼고, 가운데가 0.5초 넘게 비면 0.3초로 줄인다 → (몸통, 비어 있던 초)"""
    n = SR // 2; e = np.array([np.sqrt((a[i:i + n] ** 2).mean()) for i in range(0, len(a) - n, n)]); on = np.nonzero(e > np.median(e) * 0.45)[0]; a = a[on[0] * n:(on[-1] + 1) * n]
    n = SR // 10; e = np.array([np.sqrt((a[i:i + n] ** 2).mean()) for i in range(0, len(a) - n + 1, n)]); q = e < np.median(e) * 0.056; keep = np.ones(len(q), bool); i = 0
    while i < len(q):
        j = i
        while j < len(q) and q[j]: j += 1
        if j - i > 5: keep[i + 3:j] = False
        i = j + 1
    return np.concatenate([a[k * n:(k + 1) * n] for k in range(len(q)) if keep[k]]), float((~keep).sum()) / 10

ALL = [(k, n, v) for k in ('music', 'sfx', 'loop') for n, v in J[k].items()]
mode = sys.argv[1]; names = [a for i, a in enumerate(sys.argv[2:], 2) if not a.startswith('--') and sys.argv[i - 1] != '--takes']; takes = int(sys.argv[sys.argv.index('--takes') + 1]) if '--takes' in sys.argv else 3
todo = [t for t in ALL if not names or t[1] in names or t[0] in names]; os.makedirs(SRC, exist_ok=True)
for kind, n, v in todo:
    if mode == 'gen':
        for s in range(1, takes * (v[2] if kind == 'sfx' else 1) + 1):
            f = f'{SRC}/{n}_{s}.flac'
            if not os.path.exists(f): shutil.move(art.run(music(*v, s) if kind == 'music' else effect(v[0], max(2.0, v[1]), s))[-1], f)
    else:
        fs = sorted(f'{SRC}/{f}' for f in os.listdir(SRC) if f.rsplit('_', 1)[0] == n and f.endswith('.flac'))
        if not fs: continue
        sc = score(fs, v[0])
        if kind == 'sfx' and n.startswith(('g_', 'boom', 'impact', 'casing', 'swipe', 'drum', 'anvil')): sc = [c + punch(load(f, 1), n.startswith('g_')) for c, f in zip(sc, fs)]
        if kind == 'music': sc = [c - 0.03 * solid(load(f))[1] for c, f in zip(sc, fs)]
        order = sorted(range(len(fs)), key=lambda i: -sc[i]); print(n, [f'{fs[i].rsplit("_", 1)[1][:-5]}:{sc[i]:.2f}' for i in order], flush=True)
        if kind == 'music': a = loop(solid(load(fs[order[0]]))[0], 5); a *= 10 ** ((-19 - loud(a, 3)) / 20); save(np.clip(a, -0.98, 0.98), f'{ROOT}/public/music/{n}.ogg', 3)
        elif kind == 'loop': from scipy.signal import butter, sosfilt; a = loop(sosfilt(butter(2, 110, 'high', fs=SR, output='sos'), load(fs[order[0]]), axis=0), 3); a *= 10 ** ((-26 - loud(a, 3)) / 20); save(np.clip(a, -0.98, 0.98), f'{ROOT}/public/sfx/{n}_0.ogg', 2)
        else:
            for k, i in enumerate(order[:v[2]]): a = trim(load(fs[i], 1))[:int(SR * v[1] * 1.3)]; a[-400:] *= np.linspace(1, 0, min(400, len(a)))[:, None]; a *= min(10 ** ((-14 - loud(a, 0.1)) / 20), 0.95 / (np.abs(a).max() + 1e-9)); save(a, f'{ROOT}/public/sfx/{n}_{k}.ogg', 3)
