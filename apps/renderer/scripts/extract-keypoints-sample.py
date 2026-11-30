"""
Sample keypoint extraction for BISINDO dataset
Requires: pip install mediapipe opencv-python pillow numpy
"""
import cv2
import mediapipe as mp
import numpy as np
import json
from pathlib import Path

# Initialize MediaPipe Hands
mp_hands = mp.solutions.hands
mp_drawing = mp.solutions.drawing_utils
hands = mp_hands.Hands(
    static_image_mode=True,
    max_num_hands=2,
    min_detection_confidence=0.5
)

def extract_hand_keypoints(image_path):
    """Extract hand keypoints from image"""
    image = cv2.imread(str(image_path))
    image_rgb = cv2.cvtColor(image, cv2.COLOR_BGR2RGB)
    
    results = hands.process(image_rgb)
    
    if not results.multi_hand_landmarks:
        return None
    
    keypoints = []
    for hand_landmarks in results.multi_hand_landmarks:
        hand_kp = []
        for landmark in hand_landmarks.landmark:
            hand_kp.append([landmark.x, landmark.y, landmark.z])
        keypoints.append(hand_kp)
    
    return {
        'keypoints': keypoints,
        'image_shape': image.shape
    }

# Example usage
dataset_path = Path('D:/SEMPRO/Dataset/BISINDO Indonesian Sign Language Alphabet Image Data/BISINDO Indonesian Sign Language Alphabet Image Data/01. Original Images')
output_path = Path('./keypoints_output')
output_path.mkdir(exist_ok=True)

# Process letter A as example
letter = 'A'
letter_folder = dataset_path / letter
images = list(letter_folder.glob('*.jpg'))[:5]  # First 5 images

print(f"Processing {len(images)} images for letter {letter}...")

for img_path in images:
    keypoints = extract_hand_keypoints(img_path)
    
    if keypoints:
        output_file = output_path / f"{letter}_{img_path.stem}.json"
        with open(output_file, 'w') as f:
            json.dump({
                'filename': img_path.name,
                'keypoints': [[float(x) for x in kp] for hand in keypoints['keypoints'] for kp in hand]
            }, f, indent=2)
        print(f"✓ {img_path.name}")
    else:
        print(f"✗ {img_path.name} - no hands detected")

print(f"\nKeypoints saved to {output_path}")
