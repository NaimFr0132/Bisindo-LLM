/** node frontend/scripts/check-contact.mjs frames.json
 * Input: output frames A-Z dari build_frames_from_text, termasuk transisi.
 */
import { Vector3 } from 'three';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { applyFrame, HAND_SCALE } from '../src/stage.js';
import { loadGlbHands } from '../src/glb-hand.js';
import { requiredSeparation } from '../src/hand-contact.js';
import { TWO_HAND_LETTERS } from '../src/retarget.js';

globalThis.ProgressEvent ??= class {};
const bytes = readFileSync(new URL('../../assets/hand3d/models/hand.glb', import.meta.url));
const { right, left } = await loadGlbHands('data:model/gltf-binary;base64,' + bytes.toString('base64'), HAND_SCALE);
const frames = JSON.parse(readFileSync(process.argv[2], 'utf8'));
const seen = new Set();
const pinches = new Set();
const details = new Set();
let pairs = 0;
for (const frame of frames) {
  applyFrame(right, left, frame);
  const both = right.group.visible && left.group.visible;
  assert.equal(both, TWO_HAND_LETTERS.has(frame.letter), frame.letter);
  if ('OQR'.includes(frame.letter) && !pinches.has(frame.letter)) {
    checkPinch(right, frame.letter);
    pinches.add(frame.letter);
  }
  if ('BDEFKQT'.includes(frame.letter) && !details.has(frame.letter)) {
    checkDetails(right, left, frame.letter);
    checkPalmOrientation(right, left, frame);
    details.add(frame.letter);
  }
  if (!both) continue;
  pairs++;
  const depth = Math.min(requiredSeparation(right, left), requiredSeparation(left, right));
  assert.ok(depth < 0, `Benturan ${frame.letter} ${frame.phase}: ${depth}`);
  if (frame.phase === 'hold') {
    assert.ok(Number.isFinite(depth), `Kontak terputus: ${frame.letter}`);
    seen.add(frame.letter);
  }
}
assert.deepEqual(seen, TWO_HAND_LETTERS);
console.log(`${frames.length} frame, ${pairs} dengan dua tangan, ${seen.size} huruf, tanpa penetrasi antartangan.`);

// Sampel vertex kulit pada ruas terakhir. Batas bawah mendeteksi jari yang
// bertumpuk rapat, batas atas mendeteksi cubitan yang terbuka.
function checkPinch(rig, letter) {
  rig.group.updateMatrixWorld(true);
  const skin = rig.meshParts.reduce((a, b) =>
    a.geometry.attributes.position.count > b.geometry.attributes.position.count ? a : b);
  skin.skeleton.update();
  const { skinIndex, skinWeight } = skin.geometry.attributes;
  const vertices = (bone) => {
    const result = [];
    for (let i = 0; i < skinIndex.count; i++) {
      for (let j = 0; j < 4; j++) {
        const index = skinIndex.getComponent(i, j);
        if (skinWeight.getComponent(i, j) > 0.48 && skin.skeleton.bones[index] === bone) {
          result.push(skin.getVertexPosition(i, new Vector3()).applyMatrix4(skin.matrixWorld));
          break;
        }
      }
    }
    return result;
  };
  const thumb = vertices(rig.bones[4]);
  const finger = vertices(rig.bones[letter === 'R' ? 12 : 8]);
  let gap = Infinity;
  for (const a of thumb) for (const b of finger) gap = Math.min(gap, a.distanceTo(b));
  assert.ok(gap > 0.005 && gap < 0.05, `Jarak ujung jari ${letter}: ${gap}`);
  console.log(letter, gap.toFixed(4));
}

function checkPalmOrientation(right, left, frame) {
  // Koreksi jari tidak boleh ikut membalik pergelangan, termasuk ketika foto
  // memperlihatkan kombinasi punggung tangan, sisi telapak, dan telapak.
  const rotation = (rig) => rig.bones[0].getWorldQuaternion(rig.bones[0].quaternion.clone());
  const corrected = [rotation(right), rotation(left)];
  applyFrame(right, left, { ...frame, photo: null });
  assert.ok(corrected[0].angleTo(rotation(right)) < 1e-6, 'Arah tangan kanan ' + frame.letter);
  assert.ok(corrected[1].angleTo(rotation(left)) < 1e-6, 'Arah tangan kiri ' + frame.letter);
  applyFrame(right, left, frame);
}

function checkDetails(right, left, letter) {
  const axis = (rig, index) => new Vector3(0, 1, 0).applyQuaternion(
    rig.bones[index].getWorldQuaternion(rig.bones[index].quaternion.clone()),
  );
  const point = (rig, index) => rig.bones[index].getWorldPosition(new Vector3());
  const tip = (rig, index) => point(rig, index).addScaledVector(
    axis(rig, index), point(rig, index).distanceTo(point(rig, index - 1)) * 0.83,
  );
  const straight = (rig, base) => axis(rig, base).dot(axis(rig, base + 2)) > 0.98;
  if (letter === 'B') {
    const [index, middle, ring] = [8, 12, 16].map((i) => tip(left, i).setZ(0));
    assert.ok(Math.abs(index.distanceTo(middle) - middle.distanceTo(ring)) < 0.005, 'Jarak B');
    assert.ok(index.distanceTo(middle) > 0.25, 'Jari B terlalu rapat');
  } else if (letter === 'Q') {
    for (const base of [10, 14, 18]) assert.ok(straight(right, base), 'Tiga jari Q');
    assert.ok(axis(left, 6).dot(axis(left, 8)) < 0.95, 'Lengkungan kait Q');
    const hook = tip(left, 8);
    const ring = [point(right, 6), point(right, 7), point(right, 8), tip(right, 8),
      tip(right, 4), point(right, 4), point(right, 3)];
    let inside = false;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const a = ring[i];
      const b = ring[j];
      if ((a.y > hook.y) !== (b.y > hook.y)
          && hook.x < (b.x - a.x) * (hook.y - a.y) / (b.y - a.y) + a.x) inside = !inside;
    }
    assert.ok(inside, 'Ujung kait Q berada dalam proyeksi lubang');
  } else {
    const pointing = letter === 'T' ? [right, left] : [letter === 'E' ? right : left];
    for (const hand of pointing) {
      assert.ok(straight(hand, 6), 'Telunjuk ' + letter);
      for (const base of [10, 14, 18]) {
        assert.ok(axis(hand, base).dot(axis(hand, base + 2)) < -0.5, 'Genggaman ' + letter);
      }
      assert.ok(axis(hand, 2).dot(axis(hand, 4)) < 0.80, 'Ibu jari ' + letter);
    }
    if (letter === 'K') {
      assert.ok(axis(right, 6).dot(axis(right, 8)) < 0, 'Lengkungan K');
      assert.ok(tip(left, 8).y - point(right, 8).y > 0.4, 'Kait K menempel di bawah ujung telunjuk');
    } else if (letter === 'F') {
      // Telunjuk tegak menyilang dua jari di dekat pangkalnya, ujungnya di atas.
      const up = tip(left, 8);
      assert.ok(up.y > point(right, 7).y && up.x < point(right, 7).x, 'Silangan F');
      assert.ok(point(left, 6).y < point(right, 11).y, 'Pangkal telunjuk F di bawah dua jari');
    }
  }
}
