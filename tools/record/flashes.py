#!/usr/bin/env python3
"""Looks for flashes in a finished video that could harm people with photosensitive epilepsy.

  python3 tools/record/flashes.py <video> [--over]

After ITU-R BT.1702 / WCAG 2.3.1: a flash is a pair of opposing changes of brightness of 10% or more of full white, where the darker
picture is below 80%; more than three flashes within a second over more than a quarter of the picture fail. The same count is made for
saturated red. The picture is reduced to blocks (about 40 across the short side), so that a moving edge does not count as a flash.
Prints, for the whole file, the largest share of the picture that flashes more than three times in one second, and where; then the single
flashes that cover more than a quarter. Indicative: this is not a certified test. --over prints every second above 10%.
"""
import json, subprocess, sys
import numpy as np

file = sys.argv[1]
p = json.loads(subprocess.check_output(['ffprobe', '-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height,r_frame_rate', '-of', 'json', file]))['streams'][0]
a, b = map(int, p['r_frame_rate'].split('/')); fps = a / b
k = 40 / min(p['width'], p['height']); W, H = round(p['width'] * k), round(p['height'] * k)
raw = subprocess.check_output(['ffmpeg', '-v', 'error', '-i', file, '-vf', f'scale={W}:{H}:flags=area,format=rgb24', '-f', 'rawvideo', '-'])
rgb = np.frombuffer(raw, np.uint8).reshape(-1, H, W, 3).astype(np.float32) / 255
lin = np.where(rgb <= 0.04045, rgb / 12.92, ((rgb + 0.055) / 1.055) ** 2.4)
R, G, B = lin[..., 0], lin[..., 1], lin[..., 2]
lum = 0.2126 * R + 0.7152 * G + 0.0722 * B
red = np.maximum(0, (R - G - B)) * (R / np.maximum(R + G + B, 1e-6) >= 0.8)  # saturated red only


def swings(v, step, dark):
    """+1 / -1 in the picture in which a block has moved by `step` since its last turning point, else 0."""
    n = len(v); out = np.zeros(v.shape, np.int8)
    lo, hi, way = v[0].copy(), v[0].copy(), np.zeros(v[0].shape, np.int8)
    for i in range(1, n):
        x = v[i]
        lo, hi = np.minimum(lo, x), np.maximum(hi, x)
        up = (way <= 0) & (x - lo >= step) & (lo < dark)
        down = (way >= 0) & (hi - x >= step) & (x < dark) & ~up
        out[i][up] = 1; out[i][down] = -1
        way[up] = 1; way[down] = -1
        # after a swing only the far end is followed: a new turn is measured from the extreme reached since
        hi[up] = x[up]; lo[up] = x[up]; hi[down] = x[down]; lo[down] = x[down]
    return out


def report(name, v, step, dark):
    s = swings(v, step, dark)
    turns = np.cumsum(np.abs(s), axis=0, dtype=np.int32)
    win = round(fps); before = np.zeros_like(turns); before[win:] = turns[:-win]
    share = ((turns - before) >= 7).mean(axis=(1, 2))  # more than three pairs = seven swings or more in a second
    i = int(share.argmax())
    print(f'{name}: at most {share[i] * 100:.1f}% of the picture flashes more than 3 times in a second (at {i / fps:.2f} s) -> {"FAIL" if share[i] > 0.25 else "pass"}')
    if '--over' in sys.argv:
        for sec in range(int(len(share) / fps) + 1):
            m = share[int(sec * fps):int((sec + 1) * fps)]
            if len(m) and m.max() > 0.1: print(f'   {sec:4d} s {m.max() * 100:5.1f}%')
    # rises that reach a quarter of the picture within a tenth of a second
    w = max(1, round(fps / 10)); c = np.cumsum((s > 0), axis=0, dtype=np.int32); d = c.copy(); d[w:] -= c[:-w]
    wide = (d > 0).mean(axis=(1, 2)); last = -99
    for j in np.flatnonzero(wide > 0.25):
        if j - last > w: print(f'   single rise over {wide[j:j + w].max() * 100:.0f}% of the picture at {j / fps:.2f} s')
        last = j


report('brightness', lum, 0.1, 0.8)
report('red', red, 0.08, 9)
m = lum.mean(axis=(1, 2)); print(f'mean brightness: {m.min():.2f} to {m.max():.2f} (brightest at {m.argmax() / fps:.2f} s)')
