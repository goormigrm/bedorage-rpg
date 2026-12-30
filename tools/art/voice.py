#!/usr/bin/env python3
"""보스 대사 목소리 (2026-12-30): voice.json 의 글 → VoxCPM2 · Qwen3-TTS(둘 다 Apache-2.0 · GPU 서버 안에서) → D: art-src/voice/<모델>/<이름>~<번호>.wav → public/voice/boss_<이름>.ogg
  voice.py qwen 8 · voice.py vox 8   글로 목소리를 설계해 대사마다 N 벌   (GPU 서버에서 — HANDOVER "목소리 만들기")
  voice.py same 6                    score 뒤 — 보스마다 가장 좋은 벌 셋을 본보기로 두 대사를 같은 목소리로 다시 (VoxCPM2)
  voice.py vox 48 3,12_in            그 대사만 더
  voice.py score                     새 벌만 받아쓰기(Whisper) · 감정 세기 · 자연스러움 · 높낮이를 재서 score.json   (GPU 서버)
  voice.py pack                      두 대사의 목소리가 같은 짝을 골라 가공(낮은 겹소리 · 메아리 · 잔향)까지 구워 싣는다   (이 PC)
목소리는 모두 글로 설계한 것 — 실제 사람의 목소리를 넣거나 따라 하지 않는다"""
import glob, json, os, subprocess, sys
import numpy as np
HERE = os.path.dirname(os.path.abspath(__file__)); ROOT = os.path.dirname(os.path.dirname(HERE)); SRC = os.environ.get('VOICE_SRC') or os.path.expanduser('~/store/data/bedorage-rpg/art-src/voice'); J = json.load(open(f'{HERE}/voice.json')); SR = 48000
who = lambda k: k.replace('_in', '')


def gen(kind, n, only=None):
    import torch, soundfile as sf
    os.makedirs(f'{SRC}/{kind}', exist_ok=True); refs = {w: [None] for w in J['who']}
    if kind == 'same':
        r = json.load(open(f'{SRC}/score.json'))
        for w in refs: refs[w] = sorted((f for f in r if who(f.split('/')[1].split('~')[0]) == w and f.split('/')[0] in ('qwen', 'vox')), key=lambda f: -points(f.split('/')[1].split('~')[0], r[f]))[:3]; print(w, refs[w], flush=True)
    if kind == 'qwen':
        from qwen_tts import Qwen3TTSModel
        m = Qwen3TTSModel.from_pretrained('Qwen/Qwen3-TTS-12Hz-1.7B-VoiceDesign', device_map='cuda:0', dtype=torch.bfloat16)
        say = lambda k, text, tone, ref: (lambda w, sr: (w[0], sr))(*m.generate_voice_design(text=text, instruct=f"{J['who'][who(k)]} {tone}", language='Korean'))
    else:
        from voxcpm import VoxCPM
        m = VoxCPM.from_pretrained('openbmb/VoxCPM2', load_denoiser=False, optimize=False)
        say = lambda k, text, tone, ref: (m.generate(text=f"({J['who'][who(k)]} {tone}){text}", reference_wav_path=ref and f'{SRC}/{ref}.wav', cfg_value=2.0, inference_timesteps=20), m.tts_model.sample_rate)
    for k, (text, tone) in J['say'].items():
        if only and k not in only.split(','): continue
        if not k.endswith('_b'): text = text.replace('!', '.')  # 🌙 는 느낌표가 있으면 비명처럼 높아진다
        for i, s in ((i, s) for i in range(len(refs[who(k)])) for s in range(1, n + 1)):
            f = f'{SRC}/{kind}/{k}~{i * 100 + s}.wav'
            if os.path.exists(f): continue
            torch.manual_seed(s * 101); w, sr = say(k, text, tone, refs[who(k)][i]); sf.write(f, np.asarray(w, np.float32), sr)
        print(k, flush=True)


def load(p, sr, ch=1):
    raw = subprocess.run(['ffmpeg', '-v', 'error', '-i', p, '-f', 'f32le', '-ac', str(ch), '-ar', str(sr), '-'], capture_output=True, check=True).stdout
    a = np.frombuffer(raw, np.float32).copy(); return a if ch == 1 else a.reshape(-1, ch)


def trim(a, sr, floor=0.02, pad=0.06):
    on = np.flatnonzero(np.abs(a) > floor * np.abs(a).max()); return a[max(0, on[0] - int(sr * pad)):on[-1] + int(sr * pad)]


def cer(ref, hyp):
    ref, hyp = ([c for c in t if c.isalnum()] for t in (ref, hyp)); row = list(range(len(hyp) + 1))
    for i, c in enumerate(ref, 1):
        prev, row[0] = row[0], i
        for j, d in enumerate(hyp, 1): prev, row[j] = row[j], min(row[j] + 1, row[j - 1] + 1, prev + (c != d))
    return row[-1] / len(ref)


def judge(files):
    """[(이름, 파일)] → 파일마다 {cer, hear, mos, arousal, dominance, valence, f0, sec, emb}"""
    import torch, librosa
    from transformers import AutoProcessor, WhisperForConditionalGeneration, Wav2Vec2FeatureExtractor, WavLMForXVector, Wav2Vec2Model, Wav2Vec2PreTrainedModel
    D = 'cuda:0'; out = {f: {} for _, f in files}; A = {f: librosa.util.fix_length(w, size=max(len(w), 8000)) for _, f in files for w in [trim(librosa.load(f, sr=16000)[0], 16000)]}  # 끊긴 벌은 0.5초로 채운다
    def unload(m): m.cpu(); del m; torch.cuda.empty_cache()
    W = 'openai/whisper-large-v3-turbo'; p = AutoProcessor.from_pretrained(W); m = WhisperForConditionalGeneration.from_pretrained(W, dtype=torch.float16).to(D)
    for k, f in files:
        x = p(A[f], sampling_rate=16000, return_tensors='pt').input_features.to(D, torch.float16); t = p.batch_decode(m.generate(x, language='ko', task='transcribe', max_new_tokens=60), skip_special_tokens=True)[0].strip()
        out[f] |= {'hear': t, 'cer': round(cer(J['say'][k][0], t), 3), 'sec': round(len(A[f]) / 16000, 2)}
    unload(m); S = 'microsoft/wavlm-base-plus-sv'; p = Wav2Vec2FeatureExtractor.from_pretrained(S); m = WavLMForXVector.from_pretrained(S).to(D).eval()
    with torch.no_grad():
        for _, f in files: e = m(**p(A[f], sampling_rate=16000, return_tensors='pt').to(D)).embeddings[0]; out[f]['emb'] = [round(float(v), 5) for v in torch.nn.functional.normalize(e, dim=0)]
    unload(m)
    class Head(torch.nn.Module):
        def __init__(s, c): super().__init__(); s.dense = torch.nn.Linear(c.hidden_size, c.hidden_size); s.out_proj = torch.nn.Linear(c.hidden_size, 3)
        def forward(s, x): return s.out_proj(torch.tanh(s.dense(x)))
    class Emo(Wav2Vec2PreTrainedModel):
        def __init__(s, c): super().__init__(c); s.wav2vec2 = Wav2Vec2Model(c); s.classifier = Head(c); s.post_init()
        def forward(s, x): return s.classifier(s.wav2vec2(x)[0].mean(1))
    E = 'audeering/wav2vec2-large-robust-12-ft-emotion-msp-dim'; p = Wav2Vec2FeatureExtractor.from_pretrained(E); m = Emo.from_pretrained(E).to(D).eval()
    with torch.no_grad():
        for _, f in files: r = m(p(A[f], sampling_rate=16000, return_tensors='pt').input_values.to(D))[0]; out[f] |= dict(zip(('arousal', 'dominance', 'valence'), [round(float(v), 3) for v in r]))
    unload(m); m = torch.hub.load('tarepan/SpeechMOS:v1.2.0', 'utmos22_strong', trust_repo=True).to(D).eval()
    with torch.no_grad():
        for _, f in files: out[f]['mos'] = round(float(m(torch.from_numpy(A[f])[None].to(D), 16000)), 2)
    unload(m)
    for _, f in files: q = librosa.pyin(A[f], fmin=45, fmax=700, sr=16000)[0]; q = q[~np.isnan(q)]; out[f] |= {'f0': round(float(np.median(q))) if len(q) else 0, 'swing': round(float(12 * np.log2(np.percentile(q, 90) / np.percentile(q, 10))), 1) if len(q) > 5 else 0}
    return out


# 목소리마다: 높이 목표(Hz — 🌙 는 높게 나온 벌을 셋 반음까지 내려 맞춘다) · 겹소리 (음 내림 반음, 크기) · 메아리 (초, 크기) · 잔향 (길이 초, 크기). ☀ 는 겹소리 없이 또랑또랑하게
VOICE = {
    '3': dict(f0=95, under=[(-7, 0.4)], echo=(0.24, 0.12), verb=(1.4, 0.16), drive=1.5),
    '8': dict(f0=190, under=[(-12, 0.22), (0.35, 0.3)], echo=(0.34, 0.18), verb=(2.0, 0.22), drive=1.1),
    '12': dict(f0=130, under=[(-5, 0.35)], echo=(0.28, 0.12), verb=(1.6, 0.16), drive=1.4),
    '15': dict(f0=80, under=[(-12, 0.5), (-5, 0.25)], echo=(0.38, 0.15), verb=(2.4, 0.22), drive=1.3),
    '3_b': dict(f0=220, under=[], echo=(0.16, 0.08), verb=(0.7, 0.12), drive=1.05),
    '8_b': dict(f0=330, under=[], echo=(0.16, 0.08), verb=(0.7, 0.12), drive=1.05),
    '12_b': dict(f0=190, under=[], echo=(0.18, 0.12), verb=(0.9, 0.15), drive=1.05),
    '15_b': dict(f0=170, under=[], echo=(0.18, 0.12), verb=(0.9, 0.15), drive=1.05),
}
TAIL = 1.8  # 여운 초 — sfx.ts LINE_TAIL 과 같게


def points(k, v):
    """잘 읽었나(받아쓰기) → 감정이 세고 · 자연스럽고 · 바라는 높이인가"""
    dark = not k.endswith('_b'); lift = v['dominance'] + 0.5 * v['arousal'] if dark else v['arousal'] + 0.5 * v['valence']
    return -8 * v['cer'] + lift + 0.25 * v['mos'] + 0.02 * min(v['swing'], 12) - 0.5 * abs(np.log2(max(v['f0'], 40) / VOICE[who(k)]['f0'])) - 0.15 * max(0, v['sec'] - 5)


def choose():
    """두 대사(즉사기 · 등장)의 목소리가 같은 사람으로 들리는 짝. voice.json pick 은 못 박은 벌(가공한 뒤 받아쓰기가 틀려서 바꾼 것)"""
    r = json.load(open(f'{SRC}/score.json')); out = {}
    for w in J['who']:
        ks = [k for k in J['say'] if who(k) == w]; c = [[(n, v) for n, v in r.items() if n.split('/')[1].split('~')[0] == k and not n.startswith('heami') and J['pick'].get(k, n) == n] for k in ks]
        pair = lambda a, b: points(ks[0], a[1]) + points(ks[1], b[1]) + 2 * float(np.dot(a[1]['emb'], b[1]['emb']))
        a, b = max(((a, b) for a in c[0] for b in c[1]), key=lambda t: pair(*t)); out |= {ks[0]: a, ks[1]: b}
        for k, (n, v) in zip(ks, (a, b)): print(f"{k:8}{n:18} {v['f0']:4}Hz 폭{v['swing']:5} {v['sec']}초 받아쓰기 {v['cer']} 자연 {v['mos']} 세기 {v['arousal']} 힘 {v['dominance']} 같은목소리 {np.dot(a[1]['emb'], b[1]['emb']):.2f} | {v['hear']}")
    return {k: (f'{SRC}/{n}.wav', v['f0']) for k, (n, v) in out.items()}


def shift(a, st):
    if not st: return a
    r = subprocess.run(['ffmpeg', '-v', 'error', '-f', 'f32le', '-ac', '1', '-ar', str(SR), '-i', '-', '-af', f'rubberband=pitch={2 ** (st / 12)}:formant=shifted:pitchq=quality', '-f', 'f32le', '-'], input=a.astype(np.float32).tobytes(), capture_output=True, check=True).stdout
    b = np.frombuffer(r, np.float32); return np.pad(b, (0, max(0, len(a) - len(b))))[:len(a)]


def bake(p, k, f0):
    from scipy.signal import butter, fftconvolve, sosfilt
    P = VOICE[who(k)]; down = 0 if k.endswith('_b') else float(np.clip(6 * np.log2(P['f0'] / max(f0, 40)), -3, 0)); flt = lambda x, hz, t: sosfilt(butter(2, hz, t, fs=SR, output='sos'), x, axis=0)
    a = flt(trim(load(p, SR), SR), 55, 'high'); a /= np.abs(a).max(); d = shift(a, down)
    for st, g in P['under']: n = int(SR * 0.018); d = d + g * np.pad(flt(shift(a, down + st), 900, 'low'), (n, 0))[:len(a)]  # 저음만 깐다 — 자음은 본 목소리로 또렷하게
    d = np.tanh(P['drive'] * d / np.abs(d).max()) / np.tanh(P['drive']); n = len(d) + int(SR * TAIL); dry = np.pad(d, (0, n - len(d))); rng = np.random.default_rng(7)
    wet = np.zeros((n, 2)); t, g = P['echo']
    for i in range(1, 5): m = int(SR * t * i); e = flt(dry, 3200 / i ** 0.5, 'low')[:n - m] * g ** (1 + 0.45 * (i - 1)); wet[m:, i % 2] += e; wet[m:, 1 - i % 2] += 0.5 * e
    T, g = P['verb']; m = int(SR * T); ir = flt(rng.standard_normal((m, 2)), 4200, 'low') * np.exp(-6.9 * np.arange(m) / m)[:, None]; ir[:int(SR * 0.012)] = 0; ir /= np.sqrt((ir ** 2).sum(0))
    wet += g * np.stack([fftconvolve(dry, ir[:, c])[:n] for c in (0, 1)], 1); out = dry[:, None] + wet; out[-SR // 3:] *= np.linspace(1, 0, SR // 3)[:, None]
    # 크기: 가장 큰 0.4초를 같게, 꼭짓점은 부드럽게 눌러 0.92 안
    q = flt(out.mean(1), 100, 'high'); w = int(SR * 0.4); c = np.concatenate([[0], np.cumsum(q * q)]); out *= 10 ** ((-12 - 10 * np.log10(((c[w:] - c[:-w]) / w).max())) / 20); hot = np.abs(out) > 0.7; out[hot] = np.sign(out[hot]) * (0.7 + 0.22 * np.tanh((np.abs(out[hot]) - 0.7) / 0.22))
    f = f'{ROOT}/public/voice/boss_{k}.ogg'; subprocess.run(['ffmpeg', '-v', 'error', '-y', '-f', 'f32le', '-ac', '2', '-ar', str(SR), '-i', '-', '-c:a', 'libvorbis', '-q:a', '4', f], input=out.astype(np.float32).tobytes(), check=True); return f, len(out) / SR, np.abs(out).max()



if __name__ == '__main__':
    mode = sys.argv[1]
    if mode in ('qwen', 'vox', 'same'): gen(mode, int(sys.argv[2]), *sys.argv[3:])
    if mode == 'score':
        old = json.load(open(f'{SRC}/score.json')) if os.path.exists(f'{SRC}/score.json') else {}
        fs = [(os.path.basename(f).split('~')[0], f) for f in sorted(glob.glob(f'{SRC}/*/*~*.wav')) if f[len(SRC) + 1:-4] not in old]; r = judge(fs)
        json.dump(old | {f[len(SRC) + 1:-4]: v for f, v in r.items()}, open(f'{SRC}/score.json', 'w'), ensure_ascii=False)
    if mode == 'pack':
        for k, p in choose().items(): print(*bake(p[0], k, p[1]))
