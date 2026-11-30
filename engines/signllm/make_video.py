"""
One-command BISINDO SignLLM video generator.

Usage:
    python make_video.py "HALO DUNIA"
    python make_video.py NAMA --hold-frames 20 --transition-frames 12
    python make_video.py HAI --no-render          # only build keypoints json

Flow:
    1. interpolate keypoints from bisindo_keypoints_all.json  (no re-extraction)
    2. patch apps/renderer/src/Root.jsx SignLLM composition
    3. npx remotion render -> public/{word}_signllm.mp4
"""
import json
import re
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
ROOT_JSX = REMOTION_DIR / 'src' / 'Root.jsx'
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
    print(f'\n[1/3] Interpolating keypoints for "{word}"')
    r = subprocess.run(cmd, capture_output=True, text=True)
    print(r.stdout.strip())
    if r.returncode != 0:
        print(r.stderr.strip())
        return None
    if not out_json.exists():
        print(f'ERROR: expected output not created: {out_json}')
        return None
    return out_json


def step_patch_root(word, out_json):
    data = json.loads(out_json.read_text())
    total = data['totalFrames']
    duration = total  # no title prefix anymore

    src = ROOT_JSX.read_text()

    # Patch only the SignLLM composition block
    pattern = re.compile(r'(<Composition\s+id="SignLLM"[\s\S]*?/>)', re.MULTILINE)
    m = pattern.search(src)
    if not m:
        print('ERROR: SignLLM composition block not found in Root.jsx')
        return None

    block = m.group(1)
    block = re.sub(r'durationInFrames=\{\d+\}', f'durationInFrames={{{duration}}}', block, count=1)
    block = re.sub(r"keypointsFile: '[^']*'", f"keypointsFile: '{out_json.name}'", block, count=1)

    ROOT_JSX.write_text(src[:m.start(1)] + block + src[m.end(1):])
    print(f'\n[2/3] Patched Root.jsx: word={word}, durationInFrames={duration}')
    return duration


def step_render(word, uid):
    out_mp4 = PUBLIC / f'{word.lower()}_signllm.mp4'
    cmd = ['npx', 'remotion', 'render', 'src/index.jsx', 'SignLLM', str(out_mp4)]
    print(f'\n[3/3] Rendering {out_mp4.name}')
    # npx is a .cmd shim on Windows -> needs shell=True
    r = subprocess.run(cmd, cwd=str(REMOTION_DIR), capture_output=True,
                       text=True, shell=True)
    tail = [ln for ln in r.stdout.strip().splitlines() if ln.strip()][-5:]
    for ln in tail:
        print('  ' + ln)
    if r.returncode != 0:
        print(r.stderr.strip()[-2000:])
        return None
    if not out_mp4.exists():
        return None

    # Copy to output/ with unique ID
    OUTPUT_DIR.mkdir(parents=True, exist_ok=True)
    final_mp4 = OUTPUT_DIR / f'{uid}.mp4'
    import shutil
    shutil.copy2(out_mp4, final_mp4)
    print(f'\n✅ Copied to output: {final_mp4}')
    return final_mp4


def main():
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

    if not step_patch_root(word, out_json):
        raise SystemExit(1)

    if a.no_render:
        print('\nDone (render skipped).')
        return

    out_mp4 = step_render(word, uid)
    if not out_mp4:
        raise SystemExit(1)

    # Also copy keypoints JSON to output/
    import shutil
    out_json_copy = OUTPUT_DIR / f'{uid}_keypoints.json'
    shutil.copy2(out_json, out_json_copy)

    print(f'\n✅ Video: {out_mp4}')
    print(f'   JSON: {out_json_copy}')
    print(f'   ID : {uid}')


if __name__ == '__main__':
    main()
