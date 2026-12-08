"""
Verify orientation of letters in bisindo_keypoints_all.json.
Menampilkan orientasi setiap varian dan memberi rekomendasi varian mana yang perlu di-replace.
"""
import json
import sys
from importlib import import_module
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))
_interp = import_module('02_interpolate_hand_sequence')
hand_orientation = _interp.hand_orientation
score_variant = _interp.score_variant

BUNDLE_PATH = Path(__file__).parent.parent / "bisindo_keypoints_all.json"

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
