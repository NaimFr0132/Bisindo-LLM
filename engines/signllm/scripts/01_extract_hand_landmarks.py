"""
BISINDO Keypoint Extraction - MediaPipe HandLandmarker
Real 21-point hand landmarks (SignLLM-style)
"""
import cv2
import numpy as np
import json
import argparse
from pathlib import Path
from tqdm import tqdm

from mediapipe.tasks import python
from mediapipe.tasks.python import vision
import mediapipe as mp

MODEL_PATH = str(Path(__file__).parent.parent / 'hand_landmarker.task')

# MediaPipe hand connections (21 landmarks)
HAND_CONNECTIONS = [
    (0,1),(1,2),(2,3),(3,4),          # thumb
    (0,5),(5,6),(6,7),(7,8),          # index
    (5,9),(9,10),(10,11),(11,12),     # middle
    (9,13),(13,14),(14,15),(15,16),   # ring
    (13,17),(17,18),(18,19),(19,20),  # pinky
    (0,17)                            # palm
]


class HandKeypointExtractor:
    def __init__(self, model_path=MODEL_PATH, num_hands=2):
        base_options = python.BaseOptions(model_asset_path=model_path)
        options = vision.HandLandmarkerOptions(
            base_options=base_options,
            running_mode=vision.RunningMode.IMAGE,
            num_hands=num_hands,
            min_hand_detection_confidence=0.3,
            min_hand_presence_confidence=0.3,
            min_tracking_confidence=0.3,
        )
        self.detector = vision.HandLandmarker.create_from_options(options)

    def extract(self, image_path):
        img_bgr = cv2.imread(str(image_path))
        if img_bgr is None:
            return None

        h, w = img_bgr.shape[:2]
        img_rgb = cv2.cvtColor(img_bgr, cv2.COLOR_BGR2RGB)
        mp_image = mp.Image(image_format=mp.ImageFormat.SRGB, data=img_rgb)

        result = self.detector.detect(mp_image)

        if not result.hand_landmarks:
            return None

        hands = []
        for i, hand_landmarks in enumerate(result.hand_landmarks):
            handedness = result.handedness[i][0].category_name if result.handedness else 'Unknown'
            hands.append({
                'handedness': handedness,
                'keypoints': np.array([[lm.x, lm.y, lm.z] for lm in hand_landmarks], dtype=np.float32),
            })

        return {
            'image_path': str(image_path),
            'image_shape': [h, w, 3],
            'num_hands': len(hands),
            'hands': hands,
        }

    def close(self):
        self.detector.close()


def extract_dataset(dataset_path, output_path, letters='ABCDEFGHIJKLMNOPQRSTUVWXYZ', max_per_letter=8, min_size=50000):
    dataset_path = Path(dataset_path)
    output_path = Path(output_path)
    output_path.mkdir(parents=True, exist_ok=True)

    extractor = HandKeypointExtractor()
    stats = {'success': 0, 'no_hand': 0, 'error': 0}

    try:
        for letter in letters:
            letter_folder = dataset_path / letter
            if not letter_folder.exists():
                print(f"⚠ {letter}: folder not found")
                continue

            images = [p for p in sorted(letter_folder.glob('*.jpg')) if p.stat().st_size > min_size][:max_per_letter]
            if not images:
                print(f"⚠ {letter}: no valid images")
                continue

            letter_out = output_path / letter
            letter_out.mkdir(exist_ok=True)

            ok = 0
            for idx, img_path in enumerate(tqdm(images, desc=letter, leave=False)):
                try:
                    kp = extractor.extract(img_path)
                    if kp is None:
                        stats['no_hand'] += 1
                        continue

                    # Save per-image npy (list of dicts -> object array)
                    np.save(letter_out / f"{idx}.npy", kp, allow_pickle=True)

                    if idx == 0:
                        with open(letter_out / f"{idx}.json", 'w') as f:
                            json.dump({
                                'image_path': kp['image_path'],
                                'image_shape': kp['image_shape'],
                                'num_hands': kp['num_hands'],
                                'hands': [
                                    {
                                        'handedness': hd['handedness'],
                                        'keypoints': hd['keypoints'].tolist(),
                                    } for hd in kp['hands']
                                ],
                            }, f, indent=2)

                    stats['success'] += 1
                    ok += 1
                except Exception as e:
                    print(f"  ✗ {img_path.name}: {e}")
                    stats['error'] += 1

            print(f"✓ {letter}: {ok}/{len(images)} images with hands")
    finally:
        extractor.close()

    print("\n" + "=" * 50)
    print(f"Success: {stats['success']} | No hand: {stats['no_hand']} | Error: {stats['error']}")
    return stats


if __name__ == '__main__':
    p = argparse.ArgumentParser()
    p.add_argument('--dataset', default='D:/SEMPRO/Dataset/BISINDO Indonesian Sign Language Alphabet Image Data/BISINDO Indonesian Sign Language Alphabet Image Data/01. Original Images')
    p.add_argument('--output', default='./keypoints')
    p.add_argument('--letters', default='ABCDEFGHIJKLMNOPQRSTUVWXYZ')
    p.add_argument('--max-per-letter', type=int, default=8)
    args = p.parse_args()

    extract_dataset(args.dataset, args.output, args.letters, args.max_per_letter)
