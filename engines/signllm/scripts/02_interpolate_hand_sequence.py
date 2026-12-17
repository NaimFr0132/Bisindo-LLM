"""
BISINDO Pose Interpolation - real MediaPipe hand landmarks (21 pts/hand)
Produces Remotion-ready JSON.

Two-hand letters (A,B,D,E,F,G,H,K,M,N,P,Q,S,T,W,X,Y) emit both right_hand
and left_hand in every frame. Single-hand letters emit only the detected hand;
the missing hand is null. All hands always have exactly 21 points (never partial).
"""
import numpy as np
import json
import argparse
from pathlib import Path

NUM_LM = 21

# Letters that require BOTH hands to be extracted and rendered
TWO_HAND_LETTERS = set('ABDEFGHKMNPQSTWXY')


def _valid_hand(arr):
    """Return np.float32 array if shape is (21,3), else None."""
    a = np.asarray(arr, dtype=np.float32)
    return a if a.shape == (NUM_LM, 3) else None


def hand_orientation(keypoints):
    """Komponen z normal telapak (wrist, index MCP, pinky MCP). Negatif = menghadap kamera."""
    kp = np.asarray(keypoints, dtype=np.float64)
    n = np.cross(kp[5] - kp[0], kp[17] - kp[0])
    mag = np.linalg.norm(n)
    return float(n[2] / mag) if mag > 1e-9 else 0.0


def label_conflict(keypoints, handedness):
    """
    True kalau label kanan/kiri MediaPipe bertentangan dengan geometri tangan.
    Jari dan ibu jari selalu menekuk ke arah telapak; pada tangan kanan normal
    cross(index MCP, pinky MCP) menunjuk ke sisi telapak, pada tangan kiri ke punggung.
    Ambang 0.5 (tekukan / panjang 0->9): 95% tangan berlabel benar ada di atasnya.
    """
    kp = np.asarray(keypoints, dtype=np.float64)
    n = np.cross(kp[5] - kp[0], kp[17] - kp[0])
    unit = np.linalg.norm(kp[9] - kp[0])
    if np.linalg.norm(n) < 1e-9 or unit < 1e-9:
        return False
    n /= np.linalg.norm(n)
    flex = sum((kp[t] - kp[m]) @ n for t, m in ((8, 5), (12, 9), (16, 13), (20, 17)))
    flex = (flex + (kp[4] - kp[2]) @ n) / unit
    return abs(flex) > 0.5 and (flex > 0) != (handedness == 'Right')


def hand_score(keypoints, handedness):
    """
    10 = telapak avatar menghadap kamera, 5 = samping, 0 = punggung tangan.
    Tangan kiri adalah cerminan tangan kanan, jadi tanda normalnya dibalik; tanpa ini
    tangan kiri yang membelakangi dinilai "depan". Label yang salah membuat telapak
    ter-render terbalik dari foto, jadi dinilai 0.
    (retarget.js scoreVariantOrientation hanya memakai pembalikan kiri, untuk studio lama.)
    """
    if label_conflict(keypoints, handedness):
        return 0.0
    z = hand_orientation(keypoints)
    if handedness == 'Left':
        z = -z
    if z < -0.3:
        return 10.0
    return 5.0 if abs(z) < 0.3 else 0.0


def score_variant(variant):
    """Rata-rata skor hadap semua tangan valid di varian; -999 kalau tidak ada tangan."""
    scores = [hand_score(h['keypoints'], h.get('handedness')) for h in variant.get('hands', [])
              if _valid_hand(h.get('keypoints')) is not None]
    return sum(scores) / len(scores) if scores else -999.0


def load_letter_hands(keypoints_dir, letter, prefer='Right'):
    """Load all extracted hand sets for a letter from npy files.
    Returns dict {right, left, source} same format as load_letter_from_bundle."""
    folder = Path(keypoints_dir) / letter
    if not folder.exists():
        return None

    needs_two = letter in TWO_HAND_LETTERS
    right_hand = left_hand = None
    right_src = left_src = ''

    for npy in sorted(folder.glob('*.npy')):
        try:
            kp = np.load(npy, allow_pickle=True).item()
        except Exception:
            continue
        for hd in kp.get('hands', []):
            arr = _valid_hand(hd.get('keypoints'))
            if arr is None:
                continue
            h = hd.get('handedness', '')
            if h == 'Right' and right_hand is None:
                right_hand = arr
                right_src = npy.name
            elif h == 'Left' and left_hand is None:
                left_hand = arr
                left_src = npy.name
        if needs_two and right_hand is not None and left_hand is not None:
            break
        if not needs_two and (right_hand is not None if prefer == 'Right' else left_hand is not None):
            break

    if right_hand is None and left_hand is None:
        return None
    return {'right': right_hand, 'left': left_hand, 'source': right_src or left_src}


def load_letter_from_bundle(bundle, letter, prefer='Right'):
    """
    Load a letter's hand set from the combined bisindo_keypoints_all.json.

    Returns dict with keys:
        right: np.array (21,3) or None
        left:  np.array (21,3) or None
        source: str

    For two-hand letters, picks the variant with BOTH hands that faces the camera best.
    For single-hand letters, picks the hand that faces the camera best (preferred
    handedness breaks ties).
    """
    entry = bundle.get('letters', {}).get(letter)
    if not entry:
        return None

    needs_two = letter in TWO_HAND_LETTERS
    # Pemilihan yang sama untuk render dan penolakan varian saat belajar.
    # Setelah foto acuan ditolak, apply_memory mengeluarkannya dari variants.
    reference = entry.get('reference')
    if reference:
        preferred = next((v for v in entry.get('variants', []) if v.get('source') == reference), None)
        if preferred:
            entry = {'variants': [preferred]}

    if needs_two:
        # First pass: best-facing single variant with both hands (max keeps the first on ties)
        best = None
        for variant in entry.get('variants', []):
            right = left = None
            for hd in variant.get('hands', []):
                arr = _valid_hand(hd.get('keypoints'))
                if arr is None:
                    continue
                h = hd.get('handedness', '')
                if h == 'Right' and right is None:
                    right = arr
                elif h == 'Left' and left is None:
                    left = arr
            if right is not None and left is not None:
                score = (hand_score(right, 'Right') + hand_score(left, 'Left')) / 2
                if best is None or score > best[0]:
                    best = (score, {'right': right, 'left': left, 'source': variant.get('source', '')})
        if best:
            return best[1]

        # Second pass: collect best from separate variants
        right_hand = left_hand = None
        src = ''
        for variant in entry.get('variants', []):
            for hd in variant.get('hands', []):
                arr = _valid_hand(hd.get('keypoints'))
                if arr is None:
                    continue
                h = hd.get('handedness', '')
                if h == 'Right' and right_hand is None:
                    right_hand = arr
                    src = variant.get('source', '')
                elif h == 'Left' and left_hand is None:
                    left_hand = arr
                    if not src:
                        src = variant.get('source', '')
        if right_hand is not None or left_hand is not None:
            return {'right': right_hand, 'left': left_hand, 'source': src}
        return None

    else:
        # Single-hand letter: best-facing hand first, preferred handedness breaks ties
        best = None
        for variant in entry.get('variants', []):
            for hd in variant.get('hands', []):
                arr = _valid_hand(hd.get('keypoints'))
                h = hd.get('handedness', '')
                if arr is None or h not in ('Right', 'Left'):
                    continue
                key = (hand_score(arr, h), h == prefer)
                if best is None or key > best[0]:
                    best = (key, arr, h, variant.get('source', ''))
        if best is None:
            return None
        _, arr, hand, src = best
        return {
            'right': arr if hand == 'Right' else None,
            'left':  arr if hand == 'Left'  else None,
            'source': src,
        }


def normalize_hand(arr):
    """Center on wrist, scale to unit size -> stable interpolation."""
    pts = arr.copy()
    wrist = pts[0, :2].copy()
    pts[:, :2] -= wrist
    scale = np.linalg.norm(pts[:, :2], axis=1).max()
    if scale < 1e-6:
        scale = 1.0
    pts[:, :2] /= scale
    pts[:, 2] /= scale
    return pts, wrist, scale


def denormalize_hand(pts, anchor_xy, scale):
    out = pts.copy()
    out[:, :2] = out[:, :2] * scale + np.array(anchor_xy, dtype=np.float32)
    out[:, 2] *= scale
    return out


def ease(t, mode='smooth'):
    if mode == 'linear':
        return t
    if mode == 'cubic':
        return 4 * t ** 3 if t < 0.5 else 1 - ((-2 * t + 2) ** 3) / 2
    return t * t * (3 - 2 * t)  # smoothstep


def _prep_hand(arr):
    """Normalize a hand array. Returns {norm, anchor, scale} or None."""
    if arr is None:
        return None
    norm, anchor, scale = normalize_hand(arr)
    return {'norm': norm, 'anchor': anchor.tolist(), 'scale': float(scale)}


def _render_hand(cur_prep, nxt_prep, t, breath=1.0):
    """
    Render one hand for one frame.
    - t=None  -> hold phase, apply breath scale
    - t=float -> transition phase, interpolate toward nxt_prep
    Returns list of [x,y,z] * 21 or None if hand absent.
    """
    if cur_prep is None:
        if nxt_prep is None or t is None or t < 0.5:
            return None
        # fade-in second half of transition
        t2 = (t - 0.5) * 2.0
        pts = nxt_prep['norm'] * t2
        return denormalize_hand(pts, nxt_prep['anchor'], nxt_prep['scale']).tolist()

    if t is None:
        # Hold with subtle breath
        pts = cur_prep['norm'] * breath
        return denormalize_hand(pts, cur_prep['anchor'], cur_prep['scale']).tolist()

    if nxt_prep is None:
        if t > 0.5:
            return None
        # fade-out first half of transition
        t2 = 1.0 - t * 2.0
        pts = cur_prep['norm'] * t2
        return denormalize_hand(pts, cur_prep['anchor'], cur_prep['scale']).tolist()

    # Normal blend
    blend = cur_prep['norm'] * (1 - t) + nxt_prep['norm'] * t
    anchor = (np.array(cur_prep['anchor']) * (1 - t)
              + np.array(nxt_prep['anchor']) * t)
    scale = cur_prep['scale'] * (1 - t) + nxt_prep['scale'] * t
    return denormalize_hand(blend, anchor, scale).tolist()


def build_sequence(letters_data, hold_frames=18, transition_frames=14, mode='smooth', photo_poses=False):
    """
    letters_data: list of dicts {letter, right (np.array|None), left (np.array|None), source,
                  hold_frames (optional: overrides the default for that letter)}

    Returns list of frames:
        {right_hand: [[x,y,z]*21] or None,
         left_hand:  [[x,y,z]*21] or None,
         letter, phase}

    Every non-null hand always has exactly 21 points.
    Two-hand letters emit both; single-hand letters emit only the present one.
    """
    if photo_poses:
        # Satu pose utuh tiap frame. Hindari meratakan jari atau menukar posisi
        # dua tangan saat menghubungkan dua foto dengan arah berlawanan.
        frames = []
        poses = [{
            'right_hand': ld['right'].tolist() if ld['right'] is not None else None,
            'left_hand': ld['left'].tolist() if ld['left'] is not None else None,
            'letter': ld['letter'], 'photo': ld.get('source', ''),
        } for ld in letters_data]
        for i, pose in enumerate(poses):
            for _ in range(max(1, int(letters_data[i].get('hold_frames', hold_frames)))):
                frames.append(dict(pose, phase='hold'))
            if i + 1 < len(poses):
                for f in range(transition_frames):
                    t = (f + 1) / (transition_frames + 1)
                    release = ease(1 - abs(2 * t - 1), mode)
                    frames.append(dict(poses[i + int(t >= .5)], phase='transition', release=release))
        return frames

    # Pre-normalize
    prepped = []
    for ld in letters_data:
        prepped.append({
            'letter': ld['letter'],
            'right': _prep_hand(ld.get('right')),
            'left':  _prep_hand(ld.get('left')),
            'hold': max(1, int(ld.get('hold_frames', hold_frames))),
        })

    frames = []
    for i, cur in enumerate(prepped):
        nxt = prepped[i + 1] if i < len(prepped) - 1 else None

        # Hold frames
        hold = cur['hold']
        for f in range(hold):
            breath = 1.0 + 0.012 * np.sin(f / hold * np.pi * 2)
            frames.append({
                'right_hand': _render_hand(cur['right'], None, None, breath),
                'left_hand':  _render_hand(cur['left'],  None, None, breath),
                'letter': cur['letter'],
                'phase': 'hold',
            })

        # Transition to next
        if nxt:
            for f in range(transition_frames):
                t = ease(f / max(1, transition_frames - 1), mode)
                label = cur['letter'] if t < 0.5 else nxt['letter']
                frames.append({
                    'right_hand': _render_hand(cur['right'], nxt['right'], t),
                    'left_hand':  _render_hand(cur['left'],  nxt['left'],  t),
                    'letter': label,
                    'phase': 'transition',
                })

    return frames


def run(keypoints_dir, word, output_json, hold_frames=18, transition_frames=14,
        mode='smooth', prefer='Right', bundle_path=None):
    letters = [c for c in word.upper() if c.isalpha()]

    bundle = None
    if bundle_path:
        with open(bundle_path) as f:
            bundle = json.load(f)
        print(f"Using bundle: {bundle_path}")

    letters_data = []
    print(f"Loading keypoints for: {''.join(letters)}")
    for letter in letters:
        result = (load_letter_from_bundle(bundle, letter, prefer)
                  if bundle else load_letter_hands(keypoints_dir, letter, prefer))
        if result is None:
            print(f"  ✗ {letter}: no hand keypoints found")
            continue

        needs_two = letter in TWO_HAND_LETTERS
        r_ok = result['right'] is not None
        l_ok = result['left'] is not None
        label = f"R={'✓' if r_ok else '✗'} L={'✓' if l_ok else '✗'}"
        if needs_two and not (r_ok and l_ok):
            label += " [WARN: 2-hand letter missing one hand]"
        print(f"  ✓ {letter} ({label}, src={result['source']})")

        letters_data.append({
            'letter': letter,
            'right': result['right'],
            'left': result['left'],
            'source': result['source'],
        })

    if len(letters_data) < 2:
        print("⚠ Need at least 2 letters with keypoints")
        return None

    frames = build_sequence(letters_data, hold_frames, transition_frames, mode)
    print(f"\nGenerated {len(frames)} frames ({len(letters_data)} letters)")

    # Verify point consistency
    bad = 0
    for fi, fr in enumerate(frames):
        for side in ('right_hand', 'left_hand'):
            h = fr.get(side)
            if h is not None and len(h) != NUM_LM:
                print(f"  WARN frame {fi} {side} has {len(h)} pts (expected {NUM_LM})")
                bad += 1
    if bad:
        print(f"⚠ {bad} frames with wrong point count")
    else:
        print(f"✓ Consistency OK: all hands = {NUM_LM} points")

    payload = {
        'word': ''.join(l['letter'] for l in letters_data),
        'totalFrames': len(frames),
        'fps': 30,
        'holdFrames': hold_frames,
        'transitionFrames': transition_frames,
        'mode': mode,
        'twoHandLetters': sorted(TWO_HAND_LETTERS & {l['letter'] for l in letters_data}),
        'letters': [
            {
                'letter': h['letter'],
                'has_right': h['right'] is not None,
                'has_left': h['left'] is not None,
                'source': h['source'],
            } for h in letters_data
        ],
        'frames': frames,
    }

    out = Path(output_json)
    out.parent.mkdir(parents=True, exist_ok=True)
    with open(out, 'w') as f:
        json.dump(payload, f)

    print(f"✓ Saved: {out} ({out.stat().st_size / 1024:.1f} KB)")
    return payload


if __name__ == '__main__':
    p = argparse.ArgumentParser()
    p.add_argument('--keypoints', default='./keypoints')
    p.add_argument('--word', required=True)
    p.add_argument('--output', default=None, help='Output JSON path')
    p.add_argument('--hold-frames', type=int, default=18)
    p.add_argument('--transition-frames', type=int, default=14)
    p.add_argument('--mode', default='smooth', choices=['linear', 'smooth', 'cubic'])
    p.add_argument('--prefer-hand', default='Right', choices=['Right', 'Left'])
    p.add_argument('--bundle', default=None, help='Use combined bisindo_keypoints_all.json instead of per-letter npy files')
    args = p.parse_args()

    out = args.output or str(
        Path(__file__).resolve().parent.parent.parent.parent
        / 'apps' / 'renderer' / 'public' / f'keypoints_{args.word.lower()}.json'
    )
    run(args.keypoints, args.word, out, args.hold_frames,
        args.transition_frames, args.mode, args.prefer_hand, args.bundle)
