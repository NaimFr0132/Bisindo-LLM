# BISINDO SignLLM-style Pipeline
# Keypoint extraction + interpolation + video generation

## Requirements

```bash
pip install torch torchvision --index-url https://download.pytorch.org/whl/cpu
pip install opencv-python pillow numpy
pip install mediapipe  # Alternative jika DWPose terlalu heavy
```

## Pipeline

1. **Extract keypoints** dari dataset BISINDO (157 images × 26 letters)
2. **Interpolate poses** untuk smooth transitions
3. **Render video** dengan Remotion + keypoint overlay
4. **LLM integration** untuk planning (via Hermes)

## Dataset Structure

```
D:/SEMPRO/Dataset/BISINDO Indonesian Sign Language Alphabet Image Data/
└── 01. Original Images/
    ├── A/ (157 images)
    ├── B/ (157 images)
    └── ...
```

## Output Structure

```
bisindo-signllm/
├── keypoints/           # Extracted keypoints (JSON/NPY)
│   ├── A/
│   │   ├── 0.npy
│   │   └── ...
│   └── ...
├── interpolated/        # Interpolated sequences
└── videos/              # Final rendered videos
```

## Status

- [ ] Keypoint extraction
- [ ] Pose interpolation
- [ ] Remotion integration
- [ ] LLM planning workflow
