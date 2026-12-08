import React, { useEffect, useRef } from 'react';
import {
  buildHandRig,
  computeCanonicalLengths,
  scaleLengths,
  setDisplayMode,
} from '../hand-model.js';
import { loadGlbHands } from '../glb-hand.js';
import { computeCanonicalOffsets } from '../offsets.js';
import { THREE, HAND_SCALE, createStage, applyFrame } from '../stage.js';

/**
 * HandViewer + HandRig:
 * - Renders 3D model of both hands (Three.js + GLB/capsule fallback).
 * - Controls 21 landmarks per hand (finger motion, palm position, wrist rotation, Z depth, L/R sync).
 * - Emits live telemetry (depth Z, hand state, wrist euler rotation) via onTelemetry.
 */
export default function HandViewer({
  bundle,
  currentFrame,
  displayMode,
  onTelemetry,
  onStatus,
  onFrameCapture, // NEW: callback untuk capture frame
}) {
  const [rigReady, setRigReady] = React.useState(false);
  const containerRef = useRef(null);
  const rigsRef = useRef({ right: null, left: null, ready: false });
  const rendererRef = useRef(null); // NEW: ref ke renderer untuk capture
  const prevDepthRef = useRef({ right: 0, left: 0 });
  const displayModeRef = useRef(displayMode);
  const onTelemetryRef = useRef(onTelemetry);
  const onStatusRef = useRef(onStatus);
  const onFrameCaptureRef = useRef(onFrameCapture); // NEW
  displayModeRef.current = displayMode;
  onTelemetryRef.current = onTelemetry;
  onStatusRef.current = onStatus;
  onFrameCaptureRef.current = onFrameCapture; // NEW

  // Initialize Three.js scene + load 3D hand rigs once bundle is ready
  useEffect(() => {
    const viewport = containerRef.current;
    if (!viewport || !bundle) return;

    let disposed = false;
    let rafId = 0;

    const renderer = new THREE.WebGLRenderer({
      antialias: true,
      preserveDrawingBuffer: true,
    });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    viewport.appendChild(renderer.domElement);
    rendererRef.current = renderer; // NEW: Store renderer untuk capture

    const { scene, camera, fit } = createStage(renderer);
    const resize = () => fit(viewport.clientWidth, viewport.clientHeight);
    const ro = new ResizeObserver(resize);
    ro.observe(viewport);
    resize();

    const canonical = computeCanonicalLengths(bundle);
    const lengths = scaleLengths(canonical, HAND_SCALE);
    const { offsets } = computeCanonicalOffsets(bundle);
    const scaledOffsets = offsets.map((v) => v.clone().multiplyScalar(HAND_SCALE));

    (async () => {
      let rigRight;
      let rigLeft;
      try {
        let glb;
        try {
          glb = await loadGlbHands('/assets/hand3d/models/hand.glb', HAND_SCALE);
        } catch {
          glb = await loadGlbHands('/hand.glb', HAND_SCALE);
        }
        rigRight = glb.right;
        rigLeft = glb.left;
      } catch (err) {
        console.warn('[bisindo] GLB gagal dimuat, pakai fallback kapsul:', err.message);
        rigRight = buildHandRig(lengths, 'right', scaledOffsets);
        rigLeft = buildHandRig(lengths, 'left', scaledOffsets);
      }
      if (disposed) return;

      // Set idle pose: open hands visible at start
      rigRight.group.position.set(0.6, 0, 0);
      rigRight.group.visible = true;
      rigLeft.group.position.set(-0.6, 0, 0);
      rigLeft.group.visible = true;

      scene.add(rigRight.group);
      scene.add(rigLeft.group);
      rigsRef.current = { right: rigRight, left: rigLeft, ready: true };
      setDisplayMode(rigRight, displayModeRef.current);
      setDisplayMode(rigLeft, displayModeRef.current);
      setRigReady(true);
      onStatusRef.current?.('Rig 3D siap — ketik kata untuk mulai', 'ok');
    })();

    function animate() {
      if (disposed) return;
      rafId = requestAnimationFrame(animate);
      renderer.render(scene, camera);
      
      // NEW: Capture frame jika callback tersedia
      if (onFrameCaptureRef.current) {
        try {
          const canvas = renderer.domElement;
          const dataUrl = canvas.toDataURL('image/png');
          onFrameCaptureRef.current(dataUrl);
        } catch (e) {
          console.error('Frame capture failed:', e);
        }
      }
    }
    animate();

    return () => {
      disposed = true;
      cancelAnimationFrame(rafId);
      ro.disconnect();
      renderer.dispose();
      if (renderer.domElement.parentNode === viewport) {
        viewport.removeChild(renderer.domElement);
      }
      rigsRef.current = { right: null, left: null, ready: false };
      setRigReady(false);
    };
  }, [bundle]);

  // Update display mode (mesh / lines / both)
  useEffect(() => {
    const { right, left, ready } = rigsRef.current;
    if (!ready) return;
    setDisplayMode(right, displayMode);
    setDisplayMode(left, displayMode);
  }, [displayMode]);

  // Apply incoming 21-landmark keypoints frame to Hand Rig + compute Depth & Hand State
  useEffect(() => {
    const { right: rigRight, left: rigLeft, ready } = rigsRef.current;
    if (!ready) return;

    const applied = applyFrame(rigRight, rigLeft, currentFrame);
    if (!applied) {
      onTelemetryRef.current?.({
        handMode: 'idle',
        rightActive: false,
        leftActive: false,
        depthRight: 0,
        depthLeft: 0,
        directionRight: 'stabil',
        directionLeft: 'stabil',
        wristDegRight: [0, 0, 0],
        wristDegLeft: [0, 0, 0],
      });
      return;
    }
    const { pose, rawZRight, rawZLeft } = applied;

    const dzR = rawZRight - prevDepthRef.current.right;
    const dzL = rawZLeft - prevDepthRef.current.left;
    prevDepthRef.current = { right: rawZRight, left: rawZLeft };

    const dirLabel = (dz) => {
      if (dz > 0.002) return 'maju';
      if (dz < -0.002) return 'mundur';
      return 'stabil';
    };

    const toDeg = (q) => {
      if (!q) return [0, 0, 0];
      const e = new THREE.Euler().setFromQuaternion(q);
      return [
        Math.round(THREE.MathUtils.radToDeg(e.x)),
        Math.round(THREE.MathUtils.radToDeg(e.y)),
        Math.round(THREE.MathUtils.radToDeg(e.z)),
      ];
    };

    const rightActive = Boolean(pose.right);
    const leftActive = Boolean(pose.left);
    const handMode =
      rightActive && leftActive
        ? 'two-hands'
        : rightActive
        ? 'right-only'
        : leftActive
        ? 'left-only'
        : 'idle';

    onTelemetryRef.current?.({
      handMode,
      rightActive,
      leftActive,
      depthRight: Number(rawZRight.toFixed(4)),
      depthLeft: Number(rawZLeft.toFixed(4)),
      directionRight: rightActive ? dirLabel(dzR) : '—',
      directionLeft: leftActive ? dirLabel(dzL) : '—',
      wristDegRight: toDeg(pose.right?.quats?.[0]),
      wristDegLeft: toDeg(pose.left?.quats?.[0]),
    });
  }, [currentFrame, rigReady]);

  return <div ref={containerRef} className="viewport-canvas" />;
}
