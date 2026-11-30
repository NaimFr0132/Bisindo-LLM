// Prepare multi-image dataset for animation
import { readdirSync, copyFileSync, mkdirSync, existsSync, statSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';

const RENDERER_DIR = join(dirname(fileURLToPath(import.meta.url)), '..');
const SOURCE = 'D:/SEMPRO/Dataset/BISINDO Indonesian Sign Language Alphabet Image Data/BISINDO Indonesian Sign Language Alphabet Image Data/01. Original Images';
const DEST = join(RENDERER_DIR, 'public', 'multi');

if (!existsSync(DEST)) {
  mkdirSync(DEST, { recursive: true });
}

const letters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('');

letters.forEach(letter => {
  const srcFolder = join(SOURCE, letter);
  const destFolder = join(DEST, letter);
  
  if (!existsSync(srcFolder)) {
    console.log(`Skip ${letter} - not found`);
    return;
  }
  
  if (!existsSync(destFolder)) {
    mkdirSync(destFolder, { recursive: true });
  }
  
  const files = readdirSync(srcFolder)
    .filter(f => f.endsWith('.jpg') || f.endsWith('.png'))
    .filter(f => {
      const stat = statSync(join(srcFolder, f));
      return stat.size > 50000; // Skip files < 50KB (likely corrupt)
    })
    .slice(0, 8); // Ambil 8 gambar per huruf untuk animasi
  
  files.forEach((file, i) => {
    const src = join(srcFolder, file);
    const dest = join(destFolder, `${i}.jpg`);
    copyFileSync(src, dest);
  });
  
  console.log(`✓ ${letter} - ${files.length} images`);
});

console.log('\nMulti-image dataset ready!');
