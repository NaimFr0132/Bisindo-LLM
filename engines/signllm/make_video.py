"""
One-command BISINDO SignLLM video generator.

Usage:
    python make_video.py "HALO DUNIA"
    python make_video.py NAMA --hold-frames 20 --transition-frames 12
    python make_video.py HAI --no-render          # only build keypoints json

Flow:
    1. interpolate keypoints from bisindo_keypoints_all.json  (no re-extraction)
    2. npx remotion render SignLLM --props=... -> storage/exports/{ID}.mp4
       (Root.jsx is never modified)
"""
import json
import os
import shutil
import subprocess
import sys
import argparse
from pathlib import Path
from datetime import datetime

BASE = Path(__file__).resolve().parent.parent.parent
PY_DIR = BASE / 'engines' / 'signllm'
REMOTION_DIR = BASE / 'apps' / 'renderer'
BUNDLE = PY_DIR / 'bisindo_keypoints_all.json'
INTERPOLATE = PY_DIR / 'scripts' / '02_interpolate_hand_sequence.py'
PUBLIC = REMOTION_DIR / 'public'
OUTPUT_DIR = BASE / 'storage' / 'exports'  # final output folder with unique-ID files

PYTHON = ['py', '-3.11'] if sys.platform == 'win32' else [sys.executable]


def make_uid(word):
    """Unique ID: YYYYMMDD_HHMMSS_<first_word>"""
    ts = datetime.now().strftime('%Y%m%d_%H%M%S')
    first = word.split()[0] if word.strip() else word
    return f"{ts}_{first.upper()}"


def clean_word(raw):
    return ''.join(c for c in raw.upper() if c.isalpha())


def step_interpolate(word, hold, transition, mode, prefer):
    out_json = PUBLIC / f'keypoints_{word.lower()}.json'
    cmd = [
        *PYTHON, str(INTERPOLATE),
        '--word', word,
        '--bundle', str(BUNDLE),
        '--output', str(out_json),
        '--hold-frames', str(hold),
        '--transition-frames', str(transition),
        '--mode', mode,
        '--prefer-hand', prefer,
    ]
    print(f'\n[1/2] Interpolating keypoints for "{word}"')
    # PYTHONUTF8: tanpa ini Windows memakai cp1252 dan tanda ✓ di output membuat skrip crash.
    r = subprocess.run(cmd, capture_output=True, encoding='utf-8',
                       env={**os.environ, 'PYTHONUTF8': '1'})
    print(r.stdout.strip())
    if r.returncode != 0:
        print(r.stderr.strip())
        return None
    if not out_json.exists():
        print(f'ERROR: expected output not created: {out_json}')
        return None
    return out_json


def step_render(word, uid, out_json):
    """Render the SignLLM composition with --props; Root.jsx stays untouched."""
    OUTPUT_DIR.mkdir(parents=True, exist_ok=True)
    out_mp4 = OUTPUT_DIR / f'{uid}.mp4'
    props = OUTPUT_DIR / f'{uid}_props.json'
    total = json.loads(out_json.read_text())['totalFrames']
    props.write_text(json.dumps({'word': word, 'keypointsFile': out_json.name, 'totalFrames': total}))
    cmd = ['npx', 'remotion', 'render', 'src/index.jsx', 'SignLLM', str(out_mp4), f'--props={props}']
    print(f'\n[2/2] Rendering {out_mp4.name} ({total} frames)')
    # npx is a .cmd shim on Windows -> needs shell=True
    try:
        r = subprocess.run(cmd, cwd=str(REMOTION_DIR), capture_output=True,
                           text=True, shell=True)
    finally:
        props.unlink(missing_ok=True)
    tail = [ln for ln in r.stdout.strip().splitlines() if ln.strip()][-5:]
    for ln in tail:
        print('  ' + ln)
    if r.returncode != 0:
        print(r.stderr.strip()[-2000:])
        return None
    return out_mp4 if out_mp4.exists() else None


def main():
    sys.stdout.reconfigure(encoding='utf-8', errors='replace')
    p = argparse.ArgumentParser(description='Generate BISINDO SignLLM-style video')
    p.add_argument('text', help='Word or phrase, e.g. "HALO DUNIA"')
    p.add_argument('--hold-frames', type=int, default=18)
    p.add_argument('--transition-frames', type=int, default=14)
    p.add_argument('--mode', default='smooth', choices=['linear', 'smooth', 'cubic'])
    p.add_argument('--prefer-hand', default='Right', choices=['Right', 'Left'])
    p.add_argument('--no-render', action='store_true', help='Skip remotion render')
    a = p.parse_args()

    word = clean_word(a.text)
    if len(word) < 2:
        raise SystemExit('ERROR: need at least 2 letters (A-Z only)')
    if word != a.text.upper():
        print(f'Note: normalized "{a.text}" -> "{word}" (A-Z only)')

    uid = make_uid(word)
    print(f'ID: {uid}')

    out_json = step_interpolate(word, a.hold_frames, a.transition_frames, a.mode, a.prefer_hand)
    if not out_json:
        raise SystemExit(1)

    if a.no_render:
        print(f'\nDone (render skipped). JSON: {out_json}')
        return

    out_mp4 = step_render(word, uid, out_json)
    if not out_mp4:
        raise SystemExit(1)

    # Also copy keypoints JSON next to the video
    out_json_copy = OUTPUT_DIR / f'{uid}_keypoints.json'
    shutil.copy2(out_json, out_json_copy)

    print(f'\n✅ Video: {out_mp4}')
    print(f'   JSON : {out_json_copy}')
    print(f'   ID   : {uid}')


if __name__ == '__main__':
    main()
