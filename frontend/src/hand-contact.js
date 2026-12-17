import { Vector3 } from 'three';

// Sumbu +Z mengarah ke kamera. Ukur sisi belakang tangan depan dan sisi
// terdepan tangan belakang hanya pada petak XY yang dilalui keduanya.
// Seluruh segitiga masuk dalam kotak pembatasnya, termasuk kuku dan lengan.
function visitSurface(rig, visit) {
  rig.group.updateMatrixWorld(true);
  const p = new Vector3();
  for (const mesh of rig.meshParts) {
    mesh.skeleton.update();
    const count = mesh.geometry.attributes.position.count;
    const vertices = new Float64Array(count * 3);
    for (let i = 0; i < count; i++) {
      mesh.getVertexPosition(i, p).applyMatrix4(mesh.matrixWorld).toArray(vertices, 3 * i);
    }
    const indices = mesh.geometry.index.array;
    for (let j = 0; j < indices.length; j += 3) {
      const a = 3 * indices[j], b = 3 * indices[j + 1], c = 3 * indices[j + 2];
      const x0 = Math.floor(40 * Math.min(vertices[a], vertices[b], vertices[c]));
      const x1 = Math.floor(40 * Math.max(vertices[a], vertices[b], vertices[c]));
      const y0 = Math.floor(40 * Math.min(vertices[a+1], vertices[b+1], vertices[c+1]));
      const y1 = Math.floor(40 * Math.max(vertices[a+1], vertices[b+1], vertices[c+1]));
      const lo = Math.min(vertices[a+2], vertices[b+2], vertices[c+2]);
      const hi = Math.max(vertices[a+2], vertices[b+2], vertices[c+2]);
      for (let y = y0; y <= y1; y++) {
        for (let x = x0; x <= x1; x++) visit(y * 65536 + x, lo, hi);
      }
    }
  }
}

export function requiredSeparation(front, back) {
  const surface = new Map();
  visitSurface(back, (cell, lo, hi) => {
    if (hi > (surface.get(cell) ?? -Infinity)) surface.set(cell, hi);
  });
  let separation = -Infinity;
  visitSurface(front, (cell, lo) => {
    const z = surface.get(cell);
    if (z !== undefined) separation = Math.max(separation, z - lo);
  });
  return separation;
}

// Pose foto tetap selama hold dan transisi. Hanya translasi bersama dan
// jarak ke kamera yang berubah, sehingga jarak aman dapat dipakai ulang.
const cache = new WeakMap();
export function separateHands(right, left, frame) {
  const frontRight = 'ABFGKMNQTY'.includes(frame.letter);
  const [front, back] = frontRight ? [right, left] : [left, right];
  if (!cache.has(right)) cache.set(right, new Map());
  const poses = cache.get(right);
  const key = JSON.stringify([frame.letter, frame.right_hand, frame.left_hand]);
  if (!poses.has(key)) {
    const depth = requiredSeparation(front, back);
    if (poses.size >= 64) poses.clear();
    poses.set(key, Number.isFinite(depth) ? depth + 0.006 : 0);
  }
  const distance = poses.get(key) + (frame.release || 0) * 0.6;
  front.group.position.z += distance / 2;
  back.group.position.z -= distance / 2;
}
