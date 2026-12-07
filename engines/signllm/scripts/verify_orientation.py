"""
Verify orientation of letters in bisindo_keypoints_all.json.
Menampilkan orientasi setiap varian dan memberi rekomendasi varian mana yang perlu di-replace.
"""
import json
import math
from pathlib import Path

BUNDLE_PATH = Path(__file__).parent.parent / "bisindo_keypoints_all.json"

def cross_product(v1, v2):
    return [
        v1[1]*v2[2] - v1[2]*v2[1],
        v1[2]*v2[0] - v1[0]*v2[2],
        v1[0]*v2[1] - v1[1]*v2[0]
    ]

def magnitude(v):
    return math.sqrt(sum(x*x for x in v))

def normalize(v):
    mag = magnitude(v)
    if mag < 1e-9:
        return [0, 0, 0]
    return [x/mag for x in v]

def hand_orientation(keypoints):
    """Hitung z-component palm normal. Negatif = depan, positif = belakang."""
    wrist = keypoints[0]
    index_mcp = keypoints[5]
    pinky_mcp = keypoints[17]
    
    v1 = [index_mcp[i] - wrist[i] for i in range(3)]
    v2 = [pinky_mcp[i] - wrist[i] for i in range(3)]
    
    normal = cross_product(v1, v2)
    normal_norm = normalize(normal)
    
    return normal_norm[2]

def score_variant(variant):
    """Score varian: 10 = depan, 5 = samping, 0 = belakang. Rata-rata semua tangan."""
    hands = variant.get('hands', [])
    if not hands:
        return -999
    
    total = 0
    for hand in hands:
        z_normal = hand_orientation(hand['keypoints'])
        if z_normal < -0.3:
            total += 10  # Depan
        elif abs(z_normal) < 0.3:
            total += 5   # Samping
        else:
            total += 0   # Belakang
    
    return total / len(hands)

def main():
    with open(BUNDLE_PATH, 'r', encoding='utf-8') as f:
        bundle = json.load(f)
    
    # Target letters dengan masalah orientasi
    problem_letters = ['B', 'D', 'E', 'F', 'H', 'K', 'O', 'P', 'Q', 'U', 'X', 'Y', 'Z']
    
    print("=" * 80)
    print("VERIFIKASI ORIENTASI VARIAN")
    print("=" * 80)
    print()
    
    need_reextraction = []
    
    for letter in problem_letters:
        if letter not in bundle['letters']:
            continue
        
        data = bundle['letters'][letter]
        variants = data['variants']
        
        print(f"\n{'=' * 60}")
        print(f"Huruf {letter} ({len(variants)} varian)")
        print(f"{'=' * 60}")
        
        # Score semua varian
        scored = []
        for i, variant in enumerate(variants):
            score = score_variant(variant)
            hands = variant.get('hands', [])
            
            # Detail per tangan
            hand_info = []
            for hand in hands:
                z_norm = hand_orientation(hand['keypoints'])
                handedness = hand['handedness'][0]
                
                if z_norm < -0.3:
                    orientation = "DEPAN ✓"
                elif abs(z_norm) < 0.3:
                    orientation = "SAMPING"
                else:
                    orientation = "BELAKANG ✗"
                
                hand_info.append(f"[{handedness}] z={z_norm:6.3f} ({orientation})")
            
            source = variant.get('source', '?')
            scored.append({
                'index': i,
                'source': source,
                'score': score,
                'hand_info': hand_info,
                'variant': variant
            })
        
        # Sort by score (descending)
        scored.sort(key=lambda x: x['score'], reverse=True)
        
        # Tampilkan ranking
        for rank, item in enumerate(scored, 1):
            status = "TERPILIH" if rank == 1 else ""
            print(f"  Rank {rank}: v{item['index']} {item['source']:12s} "
                  f"score={item['score']:4.1f} {status}")
            for hi in item['hand_info']:
                print(f"         {hi}")
        
        # Check apakah ada varian depan yang cukup
        best_score = scored[0]['score']
        if best_score < 5:  # Tidak ada varian depan/samping
            print(f"\n  ⚠️  REKOMENDASI: Letter {letter} butuh re-ekstraksi (best score: {best_score:.1f})")
            need_reextraction.append(letter)
        elif best_score < 10:  # Ada samping tapi tidak ada depan
            print(f"\n  ⚡ OPTIONAL: Letter {letter} bisa ditingkatkan (best score: {best_score:.1f})")
        else:
            print(f"\n  ✓ OK: Letter {letter} punya varian depan (score: {best_score:.1f})")
    
    # Summary
    print(f"\n\n{'=' * 80}")
    print("SUMMARY")
    print(f"{'=' * 80}")
    print(f"Total huruf dicek: {len(problem_letters)}")
    print(f"Butuh re-ekstraksi (kritis): {len(need_reextraction)} huruf")
    if need_reextraction:
        print(f"  → {', '.join(need_reextraction)}")
    print()
    print("Phase 1 (Filter Orientasi): ✓ Sudah diimplementasi di frontend/src/retarget.js")
    print("Phase 2 (Re-ekstraksi): Script siap di engines/signllm/scripts/reextract_letters.py")
    print()

if __name__ == '__main__':
    main()
