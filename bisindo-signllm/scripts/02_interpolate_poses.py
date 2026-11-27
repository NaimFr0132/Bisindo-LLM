"""
BISINDO Pose Interpolation - SignLLM Style
Smooth interpolation between keypoint poses
"""
import numpy as np
from pathlib import Path
import json
from typing import List, Dict
from scipy.interpolate import interp1d

class PoseInterpolator:
    def __init__(self, interpolation_method='slerp'):
        """
        interpolation_method: 'linear', 'cubic', 'slerp' (spherical linear)
        """
        self.method = interpolation_method
    
    def interpolate_keypoints(self, pose_a, pose_b, num_frames=30):
        """
        Interpolate between two poses
        Returns list of interpolated keypoint dicts
        """
        if pose_a is None or pose_b is None:
            return None
        
        interpolated = []
        
        for i in range(num_frames):
            t = i / (num_frames - 1) if num_frames > 1 else 0
            
            frame_kp = {
                'image_path': f'interpolated_frame_{i}',
                'image_shape': pose_a.get('image_shape', [1080, 1920, 3]),
                'pose': self._interpolate_landmarks(
                    pose_a.get('pose'), 
                    pose_b.get('pose'), 
                    t
                ),
                'left_hand': self._interpolate_landmarks(
                    pose_a.get('left_hand'), 
                    pose_b.get('left_hand'), 
                    t
                ),
                'right_hand': self._interpolate_landmarks(
                    pose_a.get('right_hand'), 
                    pose_b.get('right_hand'), 
                    t
                ),
                'face': self._interpolate_landmarks(
                    pose_a.get('face'), 
                    pose_b.get('face'), 
                    t
                )
            }
            
            interpolated.append(frame_kp)
        
        return interpolated
    
    def _interpolate_landmarks(self, landmarks_a, landmarks_b, t):
        """Interpolate single landmark set"""
        if landmarks_a is None or landmarks_b is None:
            return landmarks_a if landmarks_a is not None else landmarks_b
        
        # Handle different keypoint counts by using minimum
        min_points = min(len(landmarks_a), len(landmarks_b))
        
        # Truncate to same size
        lm_a = landmarks_a[:min_points]
        lm_b = landmarks_b[:min_points]
        
        # Linear interpolation
        if self.method == 'linear':
            return lm_a * (1 - t) + lm_b * t
        
        # Smooth interpolation (ease-in-out)
        elif self.method == 'smooth':
            # Smoothstep function
            smooth_t = t * t * (3 - 2 * t)
            return lm_a * (1 - smooth_t) + lm_b * smooth_t
        
        # Cubic (for more natural movement)
        elif self.method == 'cubic':
            # Simple cubic ease-in-out
            if t < 0.5:
                cubic_t = 4 * t * t * t
            else:
                cubic_t = 1 - pow(-2 * t + 2, 3) / 2
            return lm_a * (1 - cubic_t) + lm_b * cubic_t
        
        else:
            return lm_a * (1 - t) + lm_b * t
    
    def interpolate_sequence(self, keypoints_list, frames_per_transition=20, hold_frames=10):
        """
        Interpolate full sequence of poses
        
        Args:
            keypoints_list: List of keypoint dicts
            frames_per_transition: Frames for smooth transition between poses
            hold_frames: Frames to hold each pose
        
        Returns:
            List of all interpolated frames
        """
        if len(keypoints_list) < 2:
            return keypoints_list * hold_frames if keypoints_list else []
        
        all_frames = []
        
        for i in range(len(keypoints_list)):
            # Hold current pose
            for _ in range(hold_frames):
                all_frames.append(keypoints_list[i])
            
            # Interpolate to next pose
            if i < len(keypoints_list) - 1:
                transition = self.interpolate_keypoints(
                    keypoints_list[i],
                    keypoints_list[i + 1],
                    frames_per_transition
                )
                all_frames.extend(transition)
        
        return all_frames
    
    def save_sequence(self, frames, output_path):
        """Save interpolated sequence to NPY file"""
        output_path = Path(output_path)
        output_path.parent.mkdir(parents=True, exist_ok=True)
        
        np.save(output_path, frames, allow_pickle=True)
        
        # Also save metadata
        metadata = {
            'num_frames': len(frames),
            'interpolation_method': self.method
        }
        
        json_path = output_path.with_suffix('.json')
        with open(json_path, 'w') as f:
            json.dump(metadata, f, indent=2)

def interpolate_word(keypoints_dir, word, output_dir, 
                    frames_per_transition=15, 
                    hold_frames=15,
                    method='smooth'):
    """
    Create interpolated sequence for a word
    
    Args:
        keypoints_dir: Path to keypoints folder
        word: Word to spell (e.g., 'HAI')
        output_dir: Output directory
        frames_per_transition: Transition frames
        hold_frames: Hold frames per letter
        method: Interpolation method
    """
    keypoints_dir = Path(keypoints_dir)
    output_dir = Path(output_dir)
    output_dir.mkdir(parents=True, exist_ok=True)
    
    interpolator = PoseInterpolator(method)
    
    # Load keypoints for each letter
    keypoints_sequence = []
    letters = list(word.upper())
    
    print(f"Loading keypoints for word: {word}")
    for letter in letters:
        letter_folder = keypoints_dir / letter
        
        if not letter_folder.exists():
            print(f"⚠ Keypoints for '{letter}' not found")
            continue
        
        # Load first keypoint for this letter
        npy_file = letter_folder / '0.npy'
        if npy_file.exists():
            kp = np.load(npy_file, allow_pickle=True).item()
            keypoints_sequence.append(kp)
            print(f"  ✓ {letter}")
        else:
            print(f"  ✗ {letter} - no keypoints found")
    
    if len(keypoints_sequence) < 2:
        print("⚠ Not enough keypoints to interpolate")
        return None
    
    print(f"\nInterpolating {len(keypoints_sequence)} poses...")
    interpolated = interpolator.interpolate_sequence(
        keypoints_sequence,
        frames_per_transition,
        hold_frames
    )
    
    print(f"Generated {len(interpolated)} frames")
    
    # Save
    output_file = output_dir / f"{word.lower()}_sequence.npy"
    interpolator.save_sequence(interpolated, output_file)
    
    print(f"✓ Saved to {output_file}")
    
    return interpolated

if __name__ == '__main__':
    import argparse
    
    parser = argparse.ArgumentParser(description='Interpolate BISINDO keypoint sequences')
    parser.add_argument('--keypoints', type=str, default='./keypoints',
                       help='Path to keypoints folder')
    parser.add_argument('--word', type=str, required=True,
                       help='Word to interpolate (e.g., HAI)')
    parser.add_argument('--output', type=str, default='./interpolated',
                       help='Output folder')
    parser.add_argument('--transition-frames', type=int, default=15,
                       help='Frames for transition between letters')
    parser.add_argument('--hold-frames', type=int, default=15,
                       help='Frames to hold each letter')
    parser.add_argument('--method', type=str, default='smooth',
                       choices=['linear', 'smooth', 'cubic'],
                       help='Interpolation method')
    
    args = parser.parse_args()
    
    interpolate_word(
        args.keypoints,
        args.word,
        args.output,
        args.transition_frames,
        args.hold_frames,
        args.method
    )
