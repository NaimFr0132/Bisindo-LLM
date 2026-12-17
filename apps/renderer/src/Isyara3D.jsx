import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  AbsoluteFill,
  cancelRender,
  continueRender,
  delayRender,
  staticFile,
  useCurrentFrame,
  useVideoConfig,
} from 'remotion';
// Panggung & rig yang sama dengan viewer di browser (frontend/src), supaya MP4 identik.
// Modul frontend memakai `three` dari frontend/node_modules: jalankan `npm install` di frontend.
import { THREE, HAND_SCALE, createStage, applyFrame, jointBounds } from '../../../frontend/src/stage.js';
import { loadGlbHands } from '../../../frontend/src/glb-hand.js';
import { setDisplayMode } from '../../../frontend/src/hand-model.js';

/**
 * Isyara3D: avatar tangan 3D dari frame keypoint, kamera tetap dari depan.
 * Props: { frames: [{ right_hand, left_hand, letter }] }. hand.glb dibaca dari --public-dir.
 */
export const Isyara3D = ({ frames }) => {
  const frame = useCurrentFrame();
  const { width, height } = useVideoConfig();
  const canvasRef = useRef(null);
  const stageRef = useRef(null);
  const [ready, setReady] = useState(false);
  const [handle] = useState(() => delayRender('Memuat model tangan 3D'));

  useEffect(() => {
    const renderer = new THREE.WebGLRenderer({
      canvas: canvasRef.current,
      antialias: true,
      preserveDrawingBuffer: true,
    });
    renderer.setPixelRatio(1);
    const stage = createStage(renderer);
    stage.fit(width, height);

    let alive = true;
    loadGlbHands(staticFile('hand.glb'), HAND_SCALE)
      .then(({ right, left }) => {
        if (!alive) return;
        setDisplayMode(right, 'mesh');
        setDisplayMode(left, 'mesh');
        stage.scene.add(right.group, left.group);
        // Kamera depan dibingkai ke seluruh gerakan: tangan tidak pernah keluar layar.
        const box = jointBounds(right, left, frames);
        if (box) stage.fitBox(box);
        stageRef.current = { ...stage, right, left };
        setReady(true);
        continueRender(handle);
      })
      // Tanpa model 3D tidak ada video: gagalkan render, jangan diganti diam-diam.
      .catch((err) => cancelRender(err));

    return () => {
      alive = false;
      renderer.dispose();
    };
  }, [handle, width, height, frames]);

  // Layout effect: adegan sudah digambar sebelum Remotion mengambil frame.
  useLayoutEffect(() => {
    const s = stageRef.current;
    if (!s || !frames.length) return;
    applyFrame(s.right, s.left, frames[Math.min(frame, frames.length - 1)]);
    s.render();
  }, [frame, ready, frames]);

  const release = frames[frame]?.release || 0;
  return (
    <AbsoluteFill style={{ backgroundColor: '#0a0a12' }}>
      <canvas ref={canvasRef} width={width} height={height} style={{ width: '100%', height: '100%', opacity: 1 - 0.55 * release ** 2 }} />
    </AbsoluteFill>
  );
};
