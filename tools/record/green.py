#!/usr/bin/env python3
"""Looks for pictures that a decoder has spoilt: blocks of pure green, which the game never paints.
  python3 tools/record/green.py <video>        prints the stretches; ends with 1 if there are any (needs numpy)"""
import json, subprocess, sys
import numpy as np

file, W, H = sys.argv[1], 160, 90
a, b = map(int, json.loads(subprocess.check_output(['ffprobe', '-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=r_frame_rate', '-of', 'json', file]))['streams'][0]['r_frame_rate'].split('/'))
p = subprocess.Popen(['ffmpeg', '-v', 'error', '-nostdin', '-i', file, '-vf', f'scale={W}:{H}:flags=area,format=rgb24', '-f', 'rawvideo', '-'], stdout=subprocess.PIPE)
runs, i = [], 0
while len(raw := p.stdout.read(W * H * 3)) == W * H * 3:
    x = np.frombuffer(raw, np.uint8).reshape(H, W, 3)
    share = ((x[..., 1] > 90) & (x[..., 0] < 25) & (x[..., 2] < 25)).mean()
    if share > 0.004:
        if runs and runs[-1][1] == i - 1: runs[-1][1:] = [i, max(runs[-1][2], share)]
        else: runs.append([i, i, share])
    i += 1
for s, e, share in runs: print(f'green: {s * b / a:.2f} to {(e + 1) * b / a:.2f} s, {e - s + 1} pictures, up to {share:.0%} of the picture')
print(f'{i} pictures, {len(runs)} spoilt stretches')
sys.exit(1 if runs or not i else 0)
