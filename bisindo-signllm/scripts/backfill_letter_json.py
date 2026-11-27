"""
Backfill missing per-letter sample JSON (0.json) from existing NPY files.
No re-extraction: reads keypoints/*/*.npy and writes keypoints/<L>/0.json
for the first valid npy of each letter that lacks a JSON sample.
"""
import numpy as np
import json
import argparse
from pathlib import Path


def backfill(keypoints_dir, letters=None, force=False):
    kp_dir = Path(keypoints_dir)
    written, skipped = [], []

    dirs = sorted([d for d in kp_dir.iterdir() if d.is_dir() and len(d.name) == 1])
    for folder in dirs:
        letter = folder.name
        if letters and letter not in letters:
            continue

        json_path = folder / '0.json'
        if json_path.exists() and not force:
            skipped.append(letter)
            continue

        npy_files = sorted(folder.glob('*.npy'))
        if not npy_files:
            skipped.append(letter)
            continue

        for npy in npy_files:
            try:
                kp = np.load(npy, allow_pickle=True).item()
            except Exception:
                continue

            hands = kp.get('hands', [])
            if not hands:
                continue

            with open(json_path, 'w') as f:
                json.dump({
                    'image_path': kp.get('image_path', ''),
                    'image_shape': kp.get('image_shape', []),
                    'num_hands': kp.get('num_hands', len(hands)),
                    'hands': [
                        {
                            'handedness': h.get('handedness', 'Unknown'),
                            'keypoints': np.asarray(h['keypoints']).tolist(),
                        } for h in hands
                    ],
                    'source_npy': npy.name,
                }, f, indent=2)

            written.append(f"{letter} <- {npy.name}")
            break

    print("Written:")
    for w in written:
        print(f"  ✓ {w}")
    print(f"\nTotal written: {len(written)} | skipped: {len(skipped)}")


if __name__ == '__main__':
    p = argparse.ArgumentParser()
    p.add_argument('--keypoints', default='./keypoints')
    p.add_argument('--letters', default=None, help='e.g. CDEFGOPRVX')
    p.add_argument('--force', action='store_true', help='Overwrite existing 0.json')
    a = p.parse_args()
    backfill(a.keypoints, a.letters, a.force)
