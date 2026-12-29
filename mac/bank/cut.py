#!/usr/bin/env python3
"""Cuts single notes and drum strokes out of the recordings in src/raw, for build.mjs.
Every source is CC0; CREDITS.md names them. Needs numpy and ffmpeg.  python3 cut.py [set ...]"""
import glob, json, os, re, shutil, subprocess, sys, wave
import numpy as np
SR = 48000; HERE = os.path.dirname(os.path.abspath(__file__)); RAW = HERE + '/src/raw/'; FS = RAW + 'freesound/'
NAMES = 'C C# D D# E F F# G G# A A# B'.split()
name = lambda n: NAMES[n % 12] + str(n // 12 - 1)

def load(f, ch=1):
    a = np.frombuffer(subprocess.run(['ffmpeg', '-v', 'error', '-i', f, '-ac', str(ch), '-ar', str(SR), '-f', 'f32le', '-'], capture_output=True, check=True).stdout, np.float32).astype(np.float64)
    return a.reshape(-1, ch)
class Set:
    def __init__(s, n): s.d = f'{HERE}/src/x__{n}/'; s.n = n; shutil.rmtree(s.d, ignore_errors=True); os.makedirs(s.d); s.files = []
    def put(s, f, x):
        x = np.asarray(x); x = x[:, None] if x.ndim == 1 else x; p = np.abs(x).max(); x = x / max(p, 1e-9) * min(max(p, .02), .95) if p > .95 or p < .02 else x
        w = wave.open(s.d + f, 'wb'); w.setnchannels(x.shape[1]); w.setsampwidth(3); w.setframerate(SR)
        i = np.round(x * 8388607).astype(np.int32); w.writeframes(np.stack([i & 255, i >> 8 & 255, i >> 16 & 255], -1).astype(np.uint8).tobytes()); w.close(); s.files.append([f, os.path.getsize(s.d + f)])
    def done(s): json.dump({'branch': 'local', 'files': sorted(s.files)}, open(f'{HERE}/src/x__{s.n}.json', 'w')); return f'{s.n}: {len(s.files)} recordings'
def fade(x, a=.002, b=.03):
    x = x.copy(); n, m = int(a * SR), min(int(b * SR), len(x)); s = (slice(None),) + (None,) * (x.ndim - 1); x[:n] *= np.linspace(0, 1, n)[s]; x[-m:] *= (.5 + .5 * np.cos(np.linspace(0, np.pi, m)))[s]; return x

# ---- Notes
def pitch_at(x, f0, cents=70):
    """The exact pitch near f0, from the first harmonics."""
    n = len(x); w = x * np.hanning(n); t = np.arange(n) / SR; best = (-1, f0)
    for step, span in ((10, cents), (2, 12), (.5, 2)):
        c0 = best[1]
        for c in np.arange(-span, span + .1, step):
            f = c0 * 2 ** (c / 1200); p = sum(abs((w * np.exp(-2j * np.pi * f * h * t)).sum()) for h in range(1, 6) if f * h < 8000)
            if p > best[0]: best = (p, f)
    return best[1]
def ring_on(x, midi, long=5.0, least=.7, most=3.2):
    """A plucked note that the next one cut short goes on as it would have: each overtone keeps its own pitch and its own fading."""
    n = len(x); f0 = pitch_at(x[int(.12 * SR):int(.12 * SR) + 16384], 440 * 2 ** ((midi - 69) / 12)); L = min(int(.16 * SR), n // 3); a, b = n - 2 * L - int(.03 * SR), n - L - int(.03 * SR); t = np.arange(L) / SR; w = np.hanning(L)
    out = np.zeros(int(long * SR)); T = (np.arange(len(out)) + b + L / 2) / SR - (b + L / 2) / SR; tail = np.zeros(len(out)); tm = np.arange(len(out)) / SR; mid = (b + L / 2) / SR
    for h in range(1, int(min(60, 9000 / f0)) + 1):
        def amp(at, f): return 2 * (x[at:at + L] * w * np.exp(-2j * np.pi * f * (t - L / 2 / SR))).sum() / w.sum()
        # Strings are a little stiff, so look for each overtone near its place.
        fs = f0 * h * (1 + np.linspace(-.006, .012, 25)); f = fs[np.argmax([abs(amp(b, q)) for q in fs])]
        A, B = amp(a, f), amp(b, f)
        if abs(B) < 1e-6: continue
        rate = np.clip(np.log(max(abs(A), 1e-9) / abs(B)) / (L / SR), 1 / most, 1 / (least / (1 + h * .12)) + 2)
        tail += abs(B) * np.exp(-rate * (tm - mid)).clip(0, 4) * np.cos(2 * np.pi * f * (tm - mid) + np.angle(B))
    j, k = int(mid * SR) - L // 2, int(mid * SR) + L // 2; m = np.zeros(len(out)); m[k:] = 1; m[j:k] = .5 - .5 * np.cos(np.linspace(0, np.pi, k - j)); out[:min(n, len(out))] = x[:len(out)]; out = out * np.sqrt(np.clip(1 - m ** 2, 0, 1)) if False else out * (1 - m) + tail * m
    return fade(out, .001, .6)
def cut(x, at, long, before=.02): a = max(0, int((at - before) * SR)); return x[a:int((at + long) * SR)]
def attack(x, at, back=.18):
    """The start of the pluck before a steady note: the steepest rise just before it."""
    a = max(0, int((at - back) * SR)); s = x[a:int((at + .06) * SR)]; H = 96; e = np.sqrt((s[:len(s) // H * H].reshape(-1, H) ** 2).mean(1)) + 1e-6; d = np.log(e[4:] / e[:-4]); return (a + int(d.argmax() + 1) * H) / SR

def steady(x, drop=6, win=.05):
    """The longest stretch that stays near its loudest."""
    m = x.mean(1) if x.ndim > 1 else x; H = 240; n = len(m) // H; e = (m[:n * H].reshape(n, H) ** 2).mean(1); k = max(1, int(win * SR / H)); d = 10 * np.log10(np.convolve(e, np.ones(k) / k, 'same') + 1e-12); ok = d > np.percentile(d, 92) - drop; best = (0, 0); a = None
    for i, v in enumerate(list(ok) + [False]):
        if v and a is None: a = i
        if not v and a is not None: best = max(best, (i - a, a)); a = None
    return best[1] * H, (best[0] + best[1]) * H
def hold_on(x, f, long=4.5, seam=.07):
    """A short held note goes on: pieces of its steady part follow each other, each joined where the waves meet."""
    x = x if x.ndim > 1 else x[:, None]; a, b = steady(x); rng = np.random.default_rng(3); m = x.mean(1); S = int(seam * SR); W = int(.15 * SR)
    pw = np.convolve(m ** 2, np.hanning(W) / np.hanning(W).sum(), 'same'); lev = np.sqrt(pw + 1e-9); ref = np.median(lev[a:b]); g = np.clip(ref / lev, .3, 3); g[:a] = np.minimum(g[:a], g[a]) ; y = x * g[:, None]; m = y.mean(1)
    out = y[:b].copy(); piece = min(b - a - S, int(.6 * SR)); T = int(SR / f * 1.5) + 2; w = (.5 - .5 * np.cos(np.linspace(0, np.pi, S)))[:, None]
    while len(out) < long * SR:
        tail = out[-S:].mean(1); hi = max(a + 1, b - piece - S - T); best = (-9, a)
        for o in rng.integers(a, hi, 24):
            for j in range(o, min(o + T, b - S), 1):
                q = m[j:j + S]; c = float((tail * q).sum() / np.sqrt((tail ** 2).sum() * (q ** 2).sum() + 1e-12))
                if c > best[0]: best = (c, j)
        j = best[1]; out[-S:] = out[-S:] * (1 - w) + y[j:j + S] * w; out = np.concatenate([out, y[j + S:min(b, j + S + piece)]])
    return out[:int(long * SR)]
hz = lambda n: 440 * 2 ** ((n - 69) / 12)

def harmonium():
    s = Set('harmonium'); x = load(FS + '330410.mp3')[:, 0]
    T = {36: .28, 37: 11.64, 39: 31.82, 41: 51.67, 42: 62.65, 43: 71.72, 44: 80.93, 45: 88.84, 46: 99.60, 47: 108.56, 48: 116.84, 49: 128.87, 50: 136.95, 51: 144.31, 52: 153.45, 53: 161.22, 54: 169.14, 55: 179.24, 56: 189.52, 57: 200.26, 58: 209.32, 59: 219.42, 60: 228.50, 61: 239.52, 62: 249.24, 63: 259.78, 64: 270.20, 65: 279.99, 66: 291.47, 67: 301.62, 68: 311.40, 69: 318.71, 70: 328.80, 71: 337.78, 72: 346.66, 73: 354.99, 74: 363.82}
    for n, t in T.items():
        if n % 2 == 0 or n in (73,): s.put(f'{name(n)}.wav', fade(cut(x, t, 6.4, .05)))
    return s.done()
def shakuhachi():
    s = Set('shakuhachi'); x = load(FS + '486487.mp3', 2)
    for n, t, l in ((60, 172.79, 1.70), (62, 174.51, 1.42), (63, 216.69, 2.05), (65, 189.02, 1.45), (67, 67.59, 2.36), (70, 181.97, 5.69), (72, 157.25, 3.98), (74, 228.02, 3.61), (77, 207.81, 3.11), (79, 105.01, 1.43), (81, 234.27, 1.63), (82, 235.90, 2.81)): s.put(f'{name(n)}.wav', fade(hold_on(cut(x, t, l, .12), hz(n)), .004))
    return s.done()
def whistle():
    s = Set('whistle'); x = load(FS + '255835.mp3', 2)
    for n, t, l in ((78, .13, .79), (79, 1.88, .76), (81, 2.80, 1.05)): s.put(f'{name(n)}.wav', fade(hold_on(cut(x, t, l, .05), hz(n)), .003))
    return s.done()
def veena():
    s = Set('veena'); x = load(FS + '216060.mp3')[:, 0]
    for n, ts in {36: [(52.97, .79), (65.28, .52)], 38: [(144.30, .41), (13.22, .32)], 43: [(251.28, .88), (154.09, .77)], 55: [(254.15, .92), (117.32, .67)], 57: [(85.01, .53), (209.94, .32)], 62: [(160.63, .67), (173.09, .61)], 64: [(211.99, .42), (78.47, .44)]}.items():
        for k, (t, l) in enumerate(ts): a = attack(x, t); s.put(f'{name(n)}_v1_rr{k + 1}.wav', ring_on(x[int(a * SR):int((t + l) * SR)], n, 5.5, .8, 2.6))
    return s.done()
def oud():
    s = Set('oud')
    for n, f in ((43, '172682'), (45, '172683'), (48, '172684')): x = load(FS + f + '.mp3')[:, 0]; k = np.nonzero(np.abs(x) > np.abs(x).max() * .003)[0][-1]; s.put(f'{name(n)}.wav', ring_on(x[:k], n, 4.0, .5, 1.6))
    return s.done()
def sitar():
    s = Set('sitar'); d = glob.glob(RAW + 'kaf/sitar-and-strings/*/*/Melodic/105-Sitar/')[0]; steps = [0, 2, 4, 5, 7, 9, 11]
    for i in range(26): s.put(f'{name(36 + i // 7 * 12 + steps[i % 7])}.wav', load(f'{d}Str{i + 1:02d}.flac', 2))
    return s.done()
def sf2():
    said = []
    for out, src, keep in (('bansuri', 'Bansuri', None), ('khim', 'Khim', None), ('panflute', 'Pan', None)):
        s = Set(out); fs = sorted(glob.glob(f'{RAW}sf2/{src}/*L.wav'))
        for f in fs: i, key = map(int, re.match(r'(\d+)_(\d+)', os.path.basename(f)).groups()); r = glob.glob(f'{RAW}sf2/{src}/{i + 1:03d}_*')[0]; a, b = load(f)[:, 0], load(r)[:, 0]; n = min(len(a), len(b)); s.put(f'{name(key)}.wav', np.stack([a[:n], b[:n]], 1))
        said.append(s.done())
    return '; '.join(said)
def gamelan():
    s = Set('gamelan')
    for f in sorted(glob.glob(RAW + 'sf2/balungan/*.wav')): i, key = map(int, re.match(r'(\d+)_(\d+)', os.path.basename(f)).groups()); s.put(f'{name(key)}_{i}.wav', load(f)[:, 0])
    return s.done()
def bowl():
    s = Set('bowl')
    # A bowl's note is its lowest strong ring.
    for f, lo, hi in (('421829', 150, 900), ('48325', 100, 800), ('202003', 150, 700), ('76888', 200, 1200), ('271370', 200, 2000)):
        x = load(FS + f + '.mp3', 2); m = x.mean(1); k = int(np.abs(m[:SR * 20]).argmax()); w = m[k + 4800:k + 4800 + 65536]; F = np.abs(np.fft.rfft(w * np.hanning(len(w)), 1 << 18)); fr = np.fft.rfftfreq(1 << 18, 1 / SR); q = (fr > lo) & (fr < hi); top = F[q].max(); c = fr[q][F[q] > top * .25][0]; j = (fr > c * .98) & (fr < c * 1.02); c = fr[j][F[j].argmax()]; n = 69 + 12 * np.log2(c / 440)
        print('  bowl', f, f'{c:.1f} Hz = {n:.2f}'); r = round(n); y = x[max(0, k - 960):k + SR * 9]; s.put(f'{name(r)}_{f}.wav', fade(np.stack([np.interp(np.arange(0, len(y), 2 ** ((r - n) / 12)), np.arange(len(y)), y[:, c2]) for c2 in (0, 1)], 1), .001, .8))
    return s.done()
def choir():
    """Three singers become a choir: each sings a few times at once, never quite together, as people do."""
    s = Set('choir'); rng = np.random.default_rng(7); G = lambda p: glob.glob(f'{RAW}kaf/spectmorph-voices/**/{p}', recursive=True)
    for n in range(41, 89, 3):
        who = []
        for pats in ([f'Sven-a-{n + d}.flac' for d in (0, 1, -1, 2, -2)], [f'mirko-ah-{n + d}.flac' for d in (0, 1, -1)], [f'claudia-ah-{v}-{n + d}.flac' for d in (0, 1, -1) for v in ('1', '2', '2b')]):
            for p in pats:
                g = G(p)
                if g: who.append((g[0], int(re.search(r'(\d+)\.flac', p).group(1)))); break
        if not who: continue
        out = np.zeros((int(5.2 * SR), 2)); each = max(3, 8 // len(who))
        for f, k in who:
            x = load(f)[:, 0]; p0, p1 = steady(x); x = x[p0:p1]; x = x / (np.sqrt((x ** 2).mean()) + 1e-9); hop = len(x)
            for i in range(each):
                r = 2 ** ((n - k + rng.normal(0, .07)) / 12); start = rng.uniform(0, .05); pos = np.arange(0, 5.2 - start, 1 / SR) * SR * r + rng.uniform(0, .02) * SR
                drift = np.interp(np.arange(len(pos)), np.linspace(0, len(pos), 12), rng.normal(0, .0012, 12)); pos = pos + np.cumsum(drift)
                # A short recording goes back and forth inside its steady middle, with a soft seam.
                a, b = .25 * hop, .95 * hop; span = b - a; long = pos > b; q = pos.copy(); u = (pos[long] - b) % (2 * span); q[long] = np.where(u < span, b - u, a + u - span)
                v = np.interp(q, np.arange(hop), x, right=0); pan = rng.uniform(.15, .85); g = 1 / np.sqrt(len(who) * each); o = int(start * SR); m = min(len(v), len(out) - o); out[o:o + m, 0] += v[:m] * g * np.cos(pan * np.pi / 2); out[o:o + m, 1] += v[:m] * g * np.sin(pan * np.pi / 2)
        s.put(f'{name(n)}.wav', fade(out * .15, .03, .2))
    return s.done()
def simple():
    said = []
    for out, pat, note in (('celesta', 'mustel/**/*.wav', r'([A-G]#?\d) rr1'), ('musicbox', 'sardin-music-box/**/*.wav', r'Sardin-(\d+)-'), ('steelpan', 'jsteel/**/*.flac', r'SteelDrum_0?(\d+)_.*_([1-5])(?:-1)?\.flac$')):
        s = Set(out)
        for f in sorted(glob.glob(RAW + 'kaf/' + pat, recursive=True)):
            m = re.search(note, f)
            if not m: continue
            if out == 'steelpan':
                if m.group(2) not in '135': continue
                t = f'{name(int(m.group(1)))}_vl{m.group(2)}.wav'
                if any(a == t for a, _ in s.files): continue
            else: t = (m.group(1) if out == 'celesta' else name(int(m.group(1)))) + '.wav'
            s.put(t, load(f, 2))
        said.append(s.done())
    return '; '.join(said)

# ---- Drums
def feat(w):
    H = 240; n = len(w) // H; e = 20 * np.log10(np.sqrt((w[:n * H].reshape(n, H) ** 2).mean(1)) + 1e-7); k = int(e[:max(3, n // 2)].argmax()); t = k
    while t < n - 1 and e[t] > e[k] - 18: t += 1
    s = w[k * H + 200:k * H + 6200]; F = np.abs(np.fft.rfft(s * np.hanning(len(s)), 32768)) ** 2; fr = np.fft.rfftfreq(32768, 1 / SR); q = fr > 45; P = F.sum() + 1e-12
    return dict(db=e[k], ring=(t - k) * H / SR, peak=fr[q][F[q].argmax()], cen=(np.sqrt(F) * fr).sum() / np.sqrt(F).sum(), low=F[fr < 180].sum() / P)
def strokes(f, quiet=14):
    """Every stroke that starts well clear of the one before it."""
    x = load(f)[:, 0]; H = 240; n = len(x) // H; d = 20 * np.log10(np.sqrt((x[:n * H].reshape(n, H) ** 2).mean(1)) + 1e-7); top = d.max(); on = []
    for i in range(4, n - 4):
        if d[i + 1] - d[i - 3] > 8 and d[i:i + 4].max() > top - 32 and (not on or i - on[-1] > 8): on.append(i)
    out = []
    for a, b in zip(on, on[1:] + [n]):
        if d[a:a + 4].max() - d[max(0, a - 3):a].max() < quiet: continue
        s = max(0, (a - 1) * H - 48); w = x[s:(b - 1) * H]
        if len(w) > SR * .09: out.append(dict(feat(w), at=s / SR, gap=len(w) / SR, x=w))
    return out
def pads(set_, table):
    """table: pad -> list of recordings, loudest layer last."""
    for k, l in table.items():
        for i, (layer, x) in enumerate(l): set_.put(f'p{k:02d}_vl{layer}_rr{i + 1}.wav', fade(x, .0005, .04))
def pick(ss, test, score, n=3):
    c = sorted([s for s in ss if test(s)], key=score, reverse=True)[:n]; return [(1, s['x']) for s in c]
def mix(a, b, ga=1, gb=1): n = max(len(a), len(b)); o = np.zeros(n); o[:len(a)] += a * ga; o[:len(b)] += b * gb; return o
def onset(x): k = np.nonzero(np.abs(x) > np.abs(x).max() * .06)[0][0]; return x[max(0, k - 60):]
def tabla():
    s = Set('tabla'); t = {os.path.basename(f)[6:-5]: onset(load(f)[:, 0]) for f in glob.glob(RAW + 'tabla/*.flac')}; L = lambda *n: [(1, t[k]) for k in n]
    pads(s, {0: L('na', 'na_s'), 1: L('na_o'), 2: L('te1', 'te2'), 3: L('te_ne', 'te_m'), 4: L('ghe4', 'ghe8', 'ghe1'), 5: L('ghe5', 'ghe6'), 6: L('ke3', 'ke1', 'ke2'), 7: [(1, mix(t['na'], t['ghe2'], .8)), (1, mix(t['tas2'], t['ghe3'], .8)), (1, mix(t['na'], t['ghe7'], .8))],
             8: [(1, mix(t['na_o'], t['ghe2'], .75)), (1, mix(t['na_o'], t['ghe5'], .75))], 9: L('tun1', 'tun2', 'tun3'), 10: L('tas2', 'tas3', 'tas1'), 11: L('re', 'dhec')}); return s.done()
def mridangam():
    s = Set('mridangam'); A = strokes(FS + '176276.mp3') + strokes(FS + '176272.mp3'); B = strokes(FS + '194579.mp3', 9); near = lambda v, f, w=.06: abs(v / f - 1) < w; T = {}
    print('  mridangam', len(A), len(B))
    T[4] = pick(A, lambda q: near(q['peak'], 291), lambda q: q['db'] + 60 * q['gap'])
    T[3] = pick(A, lambda q: near(q['peak'], 584) and q['cen'] < 1900, lambda q: q['db'] + 60 * q['gap'])
    T[5] = pick(A, lambda q: near(q['peak'], 584) and q['cen'] >= 1900, lambda q: q['db'] + q['cen'] / 100)
    T[9] = pick(A, lambda q: near(q['peak'], 390), lambda q: q['db'] + 30 * q['gap'])
    T[2] = pick(A + B, lambda q: q['peak'] < 130 and q['low'] > .6, lambda q: q['db'] + 50 * q['gap'] - q['cen'] / 60)
    T[0] = pick(A, lambda q: near(q['peak'], 230, .1) and q['ring'] < .12, lambda q: q['db'])
    T[1] = pick(A, lambda q: q['peak'] < 330 and q['ring'] < .09 and q['cen'] < 1500 and q['low'] < .6, lambda q: q['db'] - q['cen'] / 100)
    T[6] = pick(A, lambda q: q['cen'] > 1500 and not near(q['peak'], 584), lambda q: q['cen'] / 50 - 300 * q['ring'] + q['db'])
    T[7] = pick(A, lambda q: q['ring'] < .08 and 1500 < q['cen'] < 2300 and not near(q['peak'], 584), lambda q: q['db'])
    T[11] = pick(A + B, lambda q: q['peak'] < 220 and q['ring'] < .07, lambda q: q['db'])
    # Gumki: the bass skin pressed as it rings, so its note climbs.
    if T[2]: x = T[2][0][1]; y = ring_on(x[:int(.3 * SR)], 69 + 12 * np.log2(feat(x)['peak'] / 440), 1.1, .3, .5) if len(x) > .3 * SR else x; r = 1 + .55 * (.5 - .5 * np.cos(np.clip(np.arange(len(y)) / SR / .28, 0, 1) * np.pi)); T[8] = [(1, np.interp(np.cumsum(r), np.arange(len(y)), y, right=0))]
    T[10] = [(1, mix(a[1], b[1], .8, .9)) for a, b in zip(T[3], T[2])]
    print('   ', {k: [f"{len(x) / SR:.2f}" for _, x in v] for k, v in sorted(T.items())}); pads(s, T); return s.done()
def djembe():
    s = Set('djembe'); A = strokes(FS + '365260.mp3', 12); one = lambda f: onset(load(FS + f + '.mp3')[:, 0]); T = {}
    T[0] = [(1, one('659911'))] + pick(A, lambda q: q['peak'] < 175 and q['low'] > .7, lambda q: q['db'] + 20 * min(q['gap'], .8) - q['cen'] / 80, 2)
    T[1] = pick(A, lambda q: 175 < q['peak'] < 520 and q['cen'] < 1900, lambda q: q['db'] + 30 * min(q['gap'], .5))
    T[2] = [(1, one('659910'))] + pick(A, lambda q: q['cen'] > 2300 and q['peak'] > 300, lambda q: q['db'], 2)
    T[3] = pick(A, lambda q: 175 < q['peak'] < 700 and q['db'] > -30, lambda q: -q['ring'] * 100 + q['db'] / 4)
    print('    djembe', len(A), {k: [f"{len(x) / SR:.2f}" for _, x in v] for k, v in sorted(T.items())}); pads(s, T); return s.done()
def dhol():
    s = Set('dhol'); A = strokes(FS + '172446.mp3', 9); D = strokes(FS + '479246.mp3', 11); one = lambda f: onset(load(FS + f + '.mp3')[:, 0]); T = {}
    T[0] = pick(A, lambda q: q['peak'] < 175 and q['low'] > .25, lambda q: q['db'] + 20 * q['gap'] - q['cen'] / 100, 3)
    T[1] = pick(A, lambda q: q['peak'] > 175, lambda q: q['db'] + q['cen'] / 200)
    T[2] = pick(A, lambda q: q['cen'] > 1500, lambda q: q['db'], 2)
    T[3] = [(1, mix(a[1], b[1])) for a, b in zip(T[0], T[1])]
    T[5] = pick(D, lambda q: q['peak'] > 700, lambda q: q['db'] + 30 * q['gap'])
    print('    dhol', len(A), len(D), {k: [f"{len(x) / SR:.2f}" for _, x in v] for k, v in sorted(T.items())}); pads(s, T); return s.done()
def taiko():
    s = Set('taiko'); g = lambda n: onset(load(f'{RAW}kaf/dagu/dagu-{n}.wav', 2).mean(1)); slow = lambda x, r: np.interp(np.arange(0, len(x), r), np.arange(len(x)), x)
    # The dagu is the taiko's Chinese ancestor. A larger drum is the same drum, slower.
    pads(s, {0: [(1, slow(g(856552), .62)), (2, slow(g(856551), .62))], 1: [(1, slow(g(856550), .8)), (2, slow(g(856549), .8))], 2: [(1, g(856552)), (2, g(856551))], 4: [(1, g(856560)), (2, g(856559))], 6: [(1, slow(g(856550), 1.12)), (2, slow(g(856549), 1.12))], 7: [(1, slow(g(856550), 1.4)), (2, slow(g(856549), 1.4))], 5: [(1, g(856558)), (1, g(856557))]}); return s.done()

ALL = [harmonium, shakuhachi, whistle, veena, oud, sitar, sf2, gamelan, bowl, choir, simple, tabla, mridangam, djembe, dhol, taiko]
if __name__ == '__main__':
    from concurrent.futures import ProcessPoolExecutor
    want = [f for f in ALL if not sys.argv[1:] or f.__name__ in sys.argv[1:]]
    with ProcessPoolExecutor(6) as p:
        for r in [p.submit(f) for f in want]: print(r.result())
