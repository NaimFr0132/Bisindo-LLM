// Script untuk copy gambar dataset ke public folder Remotion
import { readdirSync, copyFileSync, mkdirSync, existsSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';

const RENDERER_DIR = join(dirname(fileURLToPath(import.meta.url)), '..');
const DATASET_PATH = 'D:/SEMPRO/Dataset/Abjad/bisindo/images/train';
const PUBLIC_PATH = join(RENDERER_DIR, 'public');

// Buat folder public jika belum ada
if (!existsSync(PUBLIC_PATH)) {
  mkdirSync(PUBLIC_PATH, { recursive: true });
}

const letters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('');

letters.forEach(letter => {
  const letterFolder = join(DATASET_PATH, letter);
  const publicLetterFolder = join(PUBLIC_PATH, letter);
  
  if (!existsSync(letterFolder)) {
    console.log(`Skip ${letter} - folder not found`);
    return;
  }
  
  // Buat folder di public
  if (!existsSync(publicLetterFolder)) {
    mkdirSync(publicLetterFolder, { recursive: true });
  }
  
  // Ambil gambar pertama
  const files = readdirSync(letterFolder).filter(f => f.endsWith('.jpg') || f.endsWith('.png'));
  if (files.length > 0) {
    const sourceFile = join(letterFolder, files[0]);
    const destFile = join(publicLetterFolder, 'image.jpg');
    copyFileSync(sourceFile, destFile);
    console.log(`✓ ${letter} -> ${destFile}`);
  } else {
    console.log(`✗ ${letter} - no images found`);
  }
});

console.log('\nDataset preparation complete!');
