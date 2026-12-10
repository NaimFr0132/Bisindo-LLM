"""
Belajar varian huruf yang lebih baik dari dataset foto.

Untuk tiap huruf yang tangannya belum menghadap ke depan (skor < 10), ekstrak
keypoint dari foto-foto dataset ({train,val}/<huruf>/*.jpg) dengan MediaPipe, nilai
arah hadapnya, lalu simpan varian terbaik ke memori (storage/memory/learned_variants.json)
beserta catatan eksperimen dan daftar foto yang sudah dicoba. Percobaan berikutnya
lanjut ke foto yang belum dicoba. Memori ini dibaca backend di setiap render, tidak
bergantung pada LLM atau API key mana pun.

    py -3.11 learn_letters.py F N Y
    py -3.11 learn_letters.py --all --max-images 400
"""
from __future__ import annotations

import argparse
import json
import os
import sys
from datetime import datetime
from importlib import import_module
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
_interp = import_module('02_interpolate_hand_sequence')

ROOT = HERE.parent.parent.parent
DEFAULT_BUNDLE = HERE.parent / 'bisindo_keypoints_all.json'
DEFAULT_MEMORY = ROOT / 'storage' / 'memory' / 'learned_variants.json'
DEFAULT_DATASET = ROOT / 'apps' / 'renderer' / 'public' / 'bisindo' / 'images'
TARGET = 10.0  # semua tangan menghadap depan
# Naik setiap rumus hand_score berubah. v2: tangan kiri tidak lagi dinilai terbalik.
SCORE_VERSION = 2
# Foto augmentasi hasil cermin kiri-kanan: isyaratnya ikut terbalik, jadi tidak boleh dipelajari.
MIRRORED_PREFIXES = ('flip',)


def letter_score(bundle, letter):
    """Skor hadap varian yang akan dipilih pipeline untuk huruf ini, atau None kalau tidak layak."""
    res = _interp.load_letter_from_bundle(bundle, letter)
    if res is None:
        return None
    hands = [(h, side) for h, side in ((res['right'], 'Right'), (res['left'], 'Left')) if h is not None]
    if letter in _interp.TWO_HAND_LETTERS and len(hands) < 2:
        return None  # huruf dua tangan wajib punya dua tangan
    return sum(_interp.hand_score(h, side) for h, side in hands) / len(hands)


def load_memory(path):
    path = Path(path)
    if not path.exists():
        return {'letters': {}, 'experiments': [], 'tried': {}, 'rejected': {}, 'score_version': SCORE_VERSION}
    memory = {'tried': {}, 'rejected': {}, **json.loads(path.read_text(encoding='utf-8'))}
    if memory.get('score_version') != SCORE_VERSION:
        # Foto yang "sudah dicoba" dinilai dengan rumus lama: coba lagi. Varian & eksperimen tetap.
        memory['tried'] = {}
        memory['score_version'] = SCORE_VERSION
    return memory


def save_memory(path, memory):
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix('.tmp')
    tmp.write_text(json.dumps(memory, indent=1), encoding='utf-8')
    os.replace(tmp, path)  # tulis atomik: memori tidak rusak kalau proses mati di tengah


def apply_memory(bundle, memory):
    """Bundle dataset + varian hasil belajar, tanpa varian yang ditolak pengguna."""
    rejected = memory.get('rejected', {})
    learned = memory.get('letters', {})
    letters = {}
    for letter, entry in bundle['letters'].items():
        bad = set(rejected.get(letter, []))
        variants = entry.get('variants', []) + learned.get(letter, [])
        letters[letter] = {**entry, 'variants': [v for v in variants if v.get('source') not in bad]}
    return {**bundle, 'letters': letters}


def learn(letters, bundle, memory_path=DEFAULT_MEMORY, dataset_dir=DEFAULT_DATASET, max_images=400,
          reject_current=False):
    """
    bundle: bundle yang sudah berisi varian memori (supaya skor 'sebelum' jujur).
    reject_current: pengguna bilang huruf ini salah. Varian yang sedang dipakai ditolak dulu,
    karena skor hadap tidak bisa mendeteksi pose terbalik atau keliru.
    Mengembalikan daftar laporan per huruf.
    """
    extractor = None  # MediaPipe dimuat hanya kalau ada foto yang belum dicoba
    memory = load_memory(memory_path)
    changed = not Path(memory_path).exists()
    reports = []
    try:
        for letter in letters:
            rejected = None
            current = _interp.load_letter_from_bundle(bundle, letter) if reject_current else None
            if current is not None:
                rejected = current['source']
                memory['rejected'].setdefault(letter, []).append(rejected)
                changed = True
                bundle = apply_memory(bundle, {'rejected': {letter: [rejected]}})
            before = letter_score(bundle, letter)
            report = {'letter': letter, 'before': before, 'after': before, 'tried': 0, 'rejected': rejected,
                      'source': None, 'at': datetime.now().isoformat(timespec='seconds')}
            tried = set(memory['tried'].get(letter, []))
            all_photos = sorted(Path(dataset_dir).glob(f'*/{letter}/*.jpg'))
            photos = [p for p in all_photos
                      if p.relative_to(dataset_dir).as_posix() not in tried
                      and not p.name.startswith(MIRRORED_PREFIXES)
                      and f'learned:{p.name}' not in memory['rejected'].get(letter, [])][:max_images]
            if before is not None and before >= TARGET:
                report['note'] = 'sudah menghadap depan'
            elif not all_photos:
                report['note'] = f'tidak ada foto di {dataset_dir}/{{train,val}}/{letter} (dataset belum dipasang?)'
            elif not photos:
                report['note'] = 'semua foto dataset untuk huruf ini sudah dicoba'
            else:
                changed = True
                if extractor is None:
                    extractor = import_module('01_extract_hand_landmarks').HandKeypointExtractor()
                best = None
                for img in photos:
                    report['tried'] += 1
                    tried.add(img.relative_to(dataset_dir).as_posix())
                    kp = extractor.extract(img)
                    if kp is None:
                        continue
                    variant = {
                        'source': f'learned:{img.name}',
                        'image_path': str(img),
                        'num_hands': kp['num_hands'],
                        'hands': [{'handedness': h['handedness'], 'keypoints': h['keypoints'].tolist()}
                                  for h in kp['hands']],
                    }
                    score = letter_score({'letters': {letter: {'variants': [variant]}}}, letter)
                    if score is not None and (best is None or score > best[0]):
                        best = (score, variant)
                        if score >= TARGET:
                            break
                if best and (before is None or best[0] > before):
                    memory['letters'].setdefault(letter, []).append(best[1])
                    report.update(after=best[0], source=best[1]['source'], note='varian baru disimpan')
                else:
                    report['note'] = 'tidak ada foto yang lebih baik'
                memory['tried'][letter] = sorted(tried)
                memory['experiments'].append(report)  # hanya percobaan nyata yang dicatat
            reports.append(report)
    finally:
        if extractor is not None:
            extractor.close()
    if changed:
        save_memory(memory_path, memory)
    return reports


def merged_bundle(bundle_path=DEFAULT_BUNDLE, memory_path=DEFAULT_MEMORY):
    bundle = json.loads(Path(bundle_path).read_text(encoding='utf-8'))
    return apply_memory(bundle, load_memory(memory_path))


if __name__ == '__main__':
    p = argparse.ArgumentParser()
    p.add_argument('letters', nargs='*', help='huruf yang dipelajari, mis. F N Y')
    p.add_argument('--all', action='store_true', help='semua huruf yang skornya < 10')
    p.add_argument('--max-images', type=int, default=400)
    p.add_argument('--dataset', default=str(DEFAULT_DATASET))
    p.add_argument('--memory', default=str(DEFAULT_MEMORY))
    a = p.parse_args()

    bundle = merged_bundle(memory_path=a.memory)
    letters = sorted(bundle['letters']) if a.all else [x.upper() for x in a.letters]
    if not letters:
        p.error('sebutkan huruf atau pakai --all')
    for r in learn(letters, bundle, a.memory, a.dataset, a.max_images):
        print(f"{r['letter']}: {r['before']} -> {r['after']} ({r['tried']} foto) {r['note']}")
