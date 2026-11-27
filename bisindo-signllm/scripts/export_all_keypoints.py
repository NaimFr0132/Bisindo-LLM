"""
Export All Keypoints to Single JSON
Consolidate all extracted keypoints (A-Z) into one JSON file.
Idempotent: re-run any time to refresh the combined file.
"""
import numpy as np
import json
import argparse
from pathlib import Path


def export_all_keypoints(keypoints_dir, output_json):
    keypoints_dir = Path(keypoints_dir)
    if not keypoints_dir.exists():
        raise SystemExit(f"Keypoints dir not found: {keypoints_dir}")

    all_data = {
        'metadata': {
            'total_letters': 0,
            'total_images': 0,
            'format': 'MediaPipe HandLandmarker (21 points per hand)',
        },
        'letters': {}
    }

    letters = sorted([d.name for d in keypoints_dir.iterdir()
                      if d.is_dir() and len(d.name) == 1])

    for letter in letters:
        npy_files = sorted((keypoints_dir / letter).glob('*.npy'))
        if not npy_files:
            continue

        letter_data = {'letter': letter, 'num_variants': len(npy_files), 'variants': []}

        for npy_file in npy_files:
            try:
                kp = np.load(npy_file, allow_pickle=True).item()
            except Exception as e:
                print(f"  ! {npy_file.name}: {e}")
                continue

            variant = {
                'source': npy_file.name,
                'image_path': kp.get('image_path', ''),
                'image_shape': kp.get('image_shape', []),
                'num_hands': kp.get('num_hands', 0),
                'hands': [],
            }
            for hand in kp.get('hands', []):
                variant['hands'].append({
                    'handedness': hand.get('handedness', 'Unknown'),
                    'keypoints': np.asarray(hand['keypoints']).tolist(),
                })
            letter_data['variants'].append(variant)
            all_data['metadata']['total_images'] += 1

        all_data['letters'][letter] = letter_data
        all_data['metadata']['total_letters'] += 1
        print(f"  {letter}: {len(letter_data['variants'])} variants")

    out = Path(output_json)
    out.parent.mkdir(parents=True, exist_ok=True)
    with open(out, 'w') as f:
        json.dump(all_data, f)

    print(f"\nLetters: {all_data['metadata']['total_letters']}")
    print(f"Images : {all_data['metadata']['total_images']}")
    print(f"Output : {out}  ({out.stat().st_size / (1024*1024):.2f} MB)")
    return all_data


if __name__ == '__main__':
    p = argparse.ArgumentParser()
    p.add_argument('--keypoints', default='./keypoints')
    p.add_argument('--output', default='./bisindo_keypoints_all.json')
    a = p.parse_args()
    export_all_keypoints(a.keypoints, a.output)
