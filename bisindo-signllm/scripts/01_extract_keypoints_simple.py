"""
BISINDO Keypoint Extraction - Simple Approach
Extract hand keypoints using cv2 + basic hand detection
Simplified version without complex MediaPipe dependencies
"""
import cv2
import numpy as np
import json
from pathlib import Path
from tqdm import tqdm
import argparse

class SimpleKeypointExtractor:
    """
    Simplified keypoint extractor
    Uses image analysis to find hand regions and approximate keypoints
    """
    def __init__(self):
        # Use OpenCV for basic hand detection
        self.face_cascade = cv2.CascadeClassifier(cv2.data.haarcascades + 'haarcascade_frontalface_default.xml')
    
    def extract_hand_region(self, image):
        """Extract hand region from image using simple heuristics"""
        # Convert to HSV for skin detection
        hsv = cv2.cvtColor(image, cv2.COLOR_BGR2HSV)
        
        # Skin color range (simplified)
        lower_skin = np.array([0, 20, 70], dtype=np.uint8)
        upper_skin = np.array([20, 255, 255], dtype=np.uint8)
        
        # Create mask
        mask = cv2.inRange(hsv, lower_skin, upper_skin)
        
        # Find contours
        contours, _ = cv2.findContours(mask, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
        
        if not contours:
            return None
        
        # Get largest contour (assume it's the hand)
        hand_contour = max(contours, key=cv2.contourArea)
        
        # Get bounding box
        x, y, w, h = cv2.boundingRect(hand_contour)
        
        # Get convex hull (approximate hand shape)
        hull = cv2.convexHull(hand_contour)
        
        # Approximate key points (simplified)
        # Just use hull points as "keypoints"
        keypoints = []
        for point in hull:
            px, py = point[0]
            # Normalize to image size
            keypoints.append([px / image.shape[1], py / image.shape[0], 0.0])
        
        return {
            'hand_keypoints': np.array(keypoints),
            'bbox': [x, y, w, h],
            'area': cv2.contourArea(hand_contour)
        }
    
    def extract(self, image_path):
        """Extract keypoints from image"""
        image = cv2.imread(str(image_path))
        if image is None:
            return None
        
        hand_data = self.extract_hand_region(image)
        
        if hand_data is None:
            return None
        
        # Return in SignLLM-compatible format
        keypoints = {
            'image_path': str(image_path),
            'image_shape': image.shape,
            'right_hand': hand_data['hand_keypoints'],  # Assume single hand
            'left_hand': None,
            'bbox': hand_data['bbox']
        }
        
        return keypoints
    
    def save_keypoints(self, keypoints, output_path):
        """Save to NPY"""
        np.save(output_path, keypoints, allow_pickle=True)
    
    def save_json(self, keypoints, output_path):
        """Save to JSON"""
        json_data = {}
        for key, value in keypoints.items():
            if isinstance(value, np.ndarray):
                json_data[key] = value.tolist()
            elif isinstance(value, tuple):
                json_data[key] = list(value)
            else:
                json_data[key] = value
        
        with open(output_path, 'w') as f:
            json.dump(json_data, f, indent=2)

def extract_dataset_simple(dataset_path, output_path, letters='HAI', max_per_letter=5):
    """Extract keypoints using simple method"""
    dataset_path = Path(dataset_path)
    output_path = Path(output_path)
    output_path.mkdir(parents=True, exist_ok=True)
    
    extractor = SimpleKeypointExtractor()
    stats = {'success': 0, 'failed': 0}
    
    for letter in letters:
        letter_folder = dataset_path / letter
        if not letter_folder.exists():
            print(f"⚠ {letter} folder not found")
            continue
        
        images = [
            img for img in letter_folder.glob('*.jpg')
            if img.stat().st_size > 50000
        ][:max_per_letter]
        
        print(f"\n{letter}: {len(images)} images")
        
        letter_output = output_path / letter
        letter_output.mkdir(exist_ok=True)
        
        for idx, img_path in enumerate(tqdm(images, desc=letter)):
            try:
                keypoints = extractor.extract(img_path)
                
                if keypoints is None:
                    stats['failed'] += 1
                    continue
                
                # Save NPY
                npy_path = letter_output / f"{idx}.npy"
                extractor.save_keypoints(keypoints, npy_path)
                
                # Save JSON (first only)
                if idx == 0:
                    json_path = letter_output / f"{idx}.json"
                    extractor.save_json(keypoints, json_path)
                
                stats['success'] += 1
                
            except Exception as e:
                print(f"  Error: {e}")
                stats['failed'] += 1
    
    print(f"\n{'='*50}")
    print(f"Success: {stats['success']}, Failed: {stats['failed']}")
    return stats

if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--dataset', type=str,
                       default='D:/SEMPRO/Dataset/BISINDO Indonesian Sign Language Alphabet Image Data/BISINDO Indonesian Sign Language Alphabet Image Data/01. Original Images')
    parser.add_argument('--output', type=str, default='./keypoints')
    parser.add_argument('--letters', type=str, default='HAI')
    parser.add_argument('--max-per-letter', type=int, default=5)
    
    args = parser.parse_args()
    
    extract_dataset_simple(
        args.dataset,
        args.output,
        args.letters,
        args.max_per_letter
    )
