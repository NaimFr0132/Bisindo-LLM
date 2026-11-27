"""
BISINDO Keypoint Extraction - SignLLM Style
Extract hand keypoints from dataset images
Uses MediaPipe Hands (v1.2.x)
"""
import cv2
import mediapipe as mp
import numpy as np
import json
from pathlib import Path
from tqdm import tqdm
import argparse

# Initialize MediaPipe Tasks
from mediapipe.tasks import python
from mediapipe.tasks.python import vision

class KeypointExtractor:
    def __init__(self):
        # MediaPipe Hands detector
        base_options = python.BaseOptions(model_asset_path='hand_landmarker.task')
        options = vision.HandLandmarkerOptions(
            base_options=base_options,
            num_hands=2,
            min_hand_detection_confidence=0.5,
            min_hand_presence_confidence=0.5,
            min_tracking_confidence=0.5
        )
        try:
            self.detector = vision.HandLandmarker.create_from_options(options)
        except:
            # Fallback: use simple MediaPipe Hands if model not found
            print("⚠ Using fallback MediaPipe Hands (simpler detection)")
            self.detector = None
            self.use_fallback = True
    
    def extract(self, image_path):
        """Extract keypoints from single image"""
        image = cv2.imread(str(image_path))
        if image is None:
            return None
        
        image_rgb = cv2.cvtColor(image, cv2.COLOR_BGR2RGB)
        results = self.holistic.process(image_rgb)
        
        if not results.pose_landmarks:
            return None
        
        # SignLLM-style structure
        keypoints = {
            'image_path': str(image_path),
            'image_shape': image.shape,
            'pose': self._serialize_landmarks(results.pose_landmarks),
            'left_hand': self._serialize_landmarks(results.left_hand_landmarks),
            'right_hand': self._serialize_landmarks(results.right_hand_landmarks),
            'face': self._serialize_landmarks(results.face_landmarks)
        }
        
        return keypoints
    
    def _serialize_landmarks(self, landmarks):
        """Convert landmarks to numpy array"""
        if landmarks is None:
            return None
        
        return np.array([[lm.x, lm.y, lm.z] for lm in landmarks.landmark])
    
    def save_keypoints(self, keypoints, output_path):
        """Save keypoints to NPY file"""
        np.save(output_path, keypoints, allow_pickle=True)
    
    def save_json(self, keypoints, output_path):
        """Save keypoints to JSON (for inspection)"""
        # Convert numpy arrays to lists
        json_data = {}
        for key, value in keypoints.items():
            if isinstance(value, np.ndarray):
                json_data[key] = value.tolist()
            else:
                json_data[key] = value
        
        with open(output_path, 'w') as f:
            json.dump(json_data, f, indent=2)
    
    def visualize(self, image_path, keypoints, output_path):
        """Draw keypoints on image for visualization"""
        image = cv2.imread(str(image_path))
        image_rgb = cv2.cvtColor(image, cv2.COLOR_BGR2RGB)
        
        # Reconstruct MediaPipe landmarks for drawing
        # (simplified - just draw keypoints as circles)
        if keypoints['pose'] is not None:
            for point in keypoints['pose']:
                x = int(point[0] * image.shape[1])
                y = int(point[1] * image.shape[0])
                cv2.circle(image_rgb, (x, y), 3, (0, 255, 0), -1)
        
        if keypoints['left_hand'] is not None:
            for point in keypoints['left_hand']:
                x = int(point[0] * image.shape[1])
                y = int(point[1] * image.shape[0])
                cv2.circle(image_rgb, (x, y), 2, (255, 0, 0), -1)
        
        if keypoints['right_hand'] is not None:
            for point in keypoints['right_hand']:
                x = int(point[0] * image.shape[1])
                y = int(point[1] * image.shape[0])
                cv2.circle(image_rgb, (x, y), 2, (0, 0, 255), -1)
        
        cv2.imwrite(str(output_path), cv2.cvtColor(image_rgb, cv2.COLOR_RGB2BGR))

def extract_dataset(dataset_path, output_path, letters='ABCDEFGHIJKLMNOPQRSTUVWXYZ', max_per_letter=8):
    """Extract keypoints from entire dataset"""
    dataset_path = Path(dataset_path)
    output_path = Path(output_path)
    output_path.mkdir(parents=True, exist_ok=True)
    
    extractor = KeypointExtractor()
    
    stats = {'success': 0, 'failed': 0, 'skipped': 0}
    
    for letter in letters:
        letter_folder = dataset_path / letter
        if not letter_folder.exists():
            print(f"⚠ {letter} folder not found, skipping")
            continue
        
        # Get valid images (> 50KB)
        images = [
            img for img in letter_folder.glob('*.jpg')
            if img.stat().st_size > 50000
        ][:max_per_letter]
        
        print(f"\nProcessing {letter}: {len(images)} images")
        
        letter_output = output_path / letter
        letter_output.mkdir(exist_ok=True)
        
        for idx, img_path in enumerate(tqdm(images, desc=letter)):
            try:
                keypoints = extractor.extract(img_path)
                
                if keypoints is None:
                    print(f"  ✗ {img_path.name} - no keypoints detected")
                    stats['failed'] += 1
                    continue
                
                # Save NPY
                npy_path = letter_output / f"{idx}.npy"
                extractor.save_keypoints(keypoints, npy_path)
                
                # Save JSON (first image only for inspection)
                if idx == 0:
                    json_path = letter_output / f"{idx}.json"
                    extractor.save_json(keypoints, json_path)
                
                stats['success'] += 1
                
            except Exception as e:
                print(f"  ✗ {img_path.name} - error: {e}")
                stats['failed'] += 1
    
    print(f"\n{'='*50}")
    print(f"Extraction complete!")
    print(f"Success: {stats['success']}")
    print(f"Failed: {stats['failed']}")
    print(f"Output: {output_path}")
    
    return stats

if __name__ == '__main__':
    parser = argparse.ArgumentParser(description='Extract keypoints from BISINDO dataset')
    parser.add_argument('--dataset', type=str, 
                       default='D:/SEMPRO/Dataset/BISINDO Indonesian Sign Language Alphabet Image Data/BISINDO Indonesian Sign Language Alphabet Image Data/01. Original Images',
                       help='Path to dataset folder')
    parser.add_argument('--output', type=str, default='./keypoints',
                       help='Output folder for keypoints')
    parser.add_argument('--letters', type=str, default='ABCDEFGHIJKLMNOPQRSTUVWXYZ',
                       help='Letters to process')
    parser.add_argument('--max-per-letter', type=int, default=8,
                       help='Maximum images per letter')
    
    args = parser.parse_args()
    
    extract_dataset(
        args.dataset,
        args.output,
        args.letters,
        args.max_per_letter
    )
