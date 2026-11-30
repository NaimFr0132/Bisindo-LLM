"""
BISINDO SignLLM-Style Pipeline - Complete Workflow
End-to-end: Extract → Interpolate → Render
"""
import subprocess
import sys
from pathlib import Path
import json
import argparse

class BISINDOPipeline:
    def __init__(self, base_dir=None):
        self.base_dir = Path(base_dir or Path(__file__).resolve().parent)
        self.keypoints_dir = self.base_dir / 'keypoints'
        self.interpolated_dir = self.base_dir / 'interpolated'
        self.videos_dir = self.base_dir / 'videos'
        self.scripts_dir = self.base_dir / 'scripts'
        
    def run_extraction(self, dataset_path, letters='ABCDEFGHIJKLMNOPQRSTUVWXYZ', max_per_letter=8):
        """Step 1: Extract keypoints from dataset"""
        print("=" * 60)
        print("STEP 1: Extracting Keypoints")
        print("=" * 60)
        
        cmd = [
            'python',
            str(self.scripts_dir / '01_extract_keypoints.py'),
            '--dataset', dataset_path,
            '--output', str(self.keypoints_dir),
            '--letters', letters,
            '--max-per-letter', str(max_per_letter)
        ]
        
        result = subprocess.run(cmd, capture_output=True, text=True)
        
        if result.returncode != 0:
            print(f"❌ Extraction failed:")
            print(result.stderr)
            return False
        
        print(result.stdout)
        print("✅ Keypoint extraction complete\n")
        return True
    
    def run_interpolation(self, word, transition_frames=15, hold_frames=15, method='smooth'):
        """Step 2: Interpolate poses for smooth transitions"""
        print("=" * 60)
        print(f"STEP 2: Interpolating Poses for '{word}'")
        print("=" * 60)
        
        cmd = [
            'python',
            str(self.scripts_dir / '02_interpolate_poses.py'),
            '--keypoints', str(self.keypoints_dir),
            '--word', word,
            '--output', str(self.interpolated_dir),
            '--transition-frames', str(transition_frames),
            '--hold-frames', str(hold_frames),
            '--method', method
        ]
        
        result = subprocess.run(cmd, capture_output=True, text=True)
        
        if result.returncode != 0:
            print(f"❌ Interpolation failed:")
            print(result.stderr)
            return False
        
        print(result.stdout)
        print("✅ Pose interpolation complete\n")
        return True
    
    def prepare_remotion_data(self, word):
        """Step 3: Prepare data for Remotion rendering"""
        print("=" * 60)
        print("STEP 3: Preparing Remotion Data")
        print("=" * 60)
        
        # Load interpolated sequence
        sequence_file = self.interpolated_dir / f"{word.lower()}_sequence.npy"
        
        if not sequence_file.exists():
            print(f"❌ Interpolated sequence not found: {sequence_file}")
            return False
        
        import numpy as np
        keypoints_sequence = np.load(sequence_file, allow_pickle=True)
        
        print(f"Loaded sequence: {len(keypoints_sequence)} frames")
        
        # Convert to JSON for Remotion
        remotion_data = {
            'word': word.upper(),
            'frames': [],
            'totalFrames': len(keypoints_sequence),
            'fps': 30
        }
        
        for i, kp in enumerate(keypoints_sequence):
            frame_data = {}
            
            for key in ['pose', 'left_hand', 'right_hand', 'face']:
                if kp.get(key) is not None:
                    frame_data[key] = kp[key].tolist()
                else:
                    frame_data[key] = None
            
            remotion_data['frames'].append(frame_data)
        
        # Save to Remotion public folder
        remotion_public = self.base_dir.parent.parent / 'apps' / 'renderer' / 'public'
        remotion_public.mkdir(parents=True, exist_ok=True)
        
        output_json = remotion_public / f'keypoints_{word.lower()}.json'
        with open(output_json, 'w') as f:
            json.dump(remotion_data, f)
        
        print(f"✅ Saved Remotion data: {output_json}\n")
        return True
    
    def render_video(self, word):
        """Step 4: Render video with Remotion"""
        print("=" * 60)
        print("STEP 4: Rendering Video with Remotion")
        print("=" * 60)
        
        remotion_dir = self.base_dir.parent.parent / 'apps' / 'renderer'
        
        # Note: Remotion rendering akan di-handle oleh Hermes
        # Script ini hanya prepare data
        
        print(f"📹 Ready to render video for '{word}'")
        print(f"   Run: cd {remotion_dir}")
        print(f"        npx remotion render src/index.jsx SignLLM public/{word.lower()}_signllm.mp4")
        print()
        
        return True
    
    def run_full_pipeline(self, word, dataset_path=None, 
                         extract=True, interpolate=True, 
                         transition_frames=15, hold_frames=15):
        """Run complete pipeline"""
        print("\n" + "=" * 60)
        print(f"BISINDO SignLLM-Style Pipeline")
        print(f"Word: {word.upper()}")
        print("=" * 60 + "\n")
        
        if dataset_path is None:
            dataset_path = 'D:/SEMPRO/Dataset/BISINDO Indonesian Sign Language Alphabet Image Data/BISINDO Indonesian Sign Language Alphabet Image Data/01. Original Images'
        
        # Step 1: Extract (only if needed)
        if extract:
            if not self.run_extraction(dataset_path, letters=word.upper()):
                return False
        
        # Step 2: Interpolate
        if interpolate:
            if not self.run_interpolation(word, transition_frames, hold_frames):
                return False
        
        # Step 3: Prepare Remotion data
        if not self.prepare_remotion_data(word):
            return False
        
        # Step 4: Info for rendering
        self.render_video(word)
        
        print("=" * 60)
        print("✅ Pipeline Complete!")
        print("=" * 60)
        
        return True

if __name__ == '__main__':
    parser = argparse.ArgumentParser(description='BISINDO SignLLM-Style Pipeline')
    parser.add_argument('--word', type=str, required=True,
                       help='Word to generate (e.g., HAI)')
    parser.add_argument('--skip-extract', action='store_true',
                       help='Skip keypoint extraction (if already extracted)')
    parser.add_argument('--transition-frames', type=int, default=15,
                       help='Frames for smooth transitions')
    parser.add_argument('--hold-frames', type=int, default=15,
                       help='Frames to hold each letter')
    
    args = parser.parse_args()
    
    pipeline = BISINDOPipeline()
    
    success = pipeline.run_full_pipeline(
        word=args.word,
        extract=not args.skip_extract,
        transition_frames=args.transition_frames,
        hold_frames=args.hold_frames
    )
    
    sys.exit(0 if success else 1)
