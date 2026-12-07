import React, { useEffect, useRef } from 'react';
import * as THREE from 'three';
import {
  buildHandRig,
  computeCanonicalLengths,
  scaleLengths,
  applyBoneQuats,
  setDisplayMode,
} from '../hand-model.js';
import { loadGlbHands, applyGlbBoneQuats } from '../glb-hand.js';
import { computeCanonicalOffsets } from '../offsets.js';
import { poseFromRawHands } from '../retarget.js';

const HAND_SCALE = 1.0;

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
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    viewport.appendChild(renderer.domElement);
    rendererRef.current = renderer; // NEW: Store renderer untuk capture

    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#0a0a12');
    scene.fog = new THREE.Fog('#0a0a12', 14, 30);

    const camera = new THREE.PerspectiveCamera(38, 1, 0.1, 100);
    const CAMERA_BASE_DISTANCE = 7.5;
    const CAMERA_TARGET = new THREE.Vector3(0, 0.25, 0);
    const FIT_WIDTH = 6.4;
    camera.position.set(0, 0.35, CAMERA_BASE_DISTANCE);
    camera.lookAt(CAMERA_TARGET);

    const hemi = new THREE.HemisphereLight('#ffffff', '#3a2a22', 1.1);
    hemi.position.set(0, 8, 0);
    scene.add(hemi);
    scene.add(new THREE.AmbientLight('#ffffff', 0.25));

    const keyLight = new THREE.DirectionalLight('#ffffff', 1.9);
    keyLight.position.set(3.5, 6, 5);
    keyLight.castShadow = true;
    keyLight.shadow.mapSize.set(1024, 1024);
    keyLight.shadow.camera.near = 1;
    keyLight.shadow.camera.far = 20;
    keyLight.shadow.camera.left = -5;
    keyLight.shadow.camera.right = 5;
    keyLight.shadow.camera.top = 5;
    keyLight.shadow.camera.bottom = -5;
    keyLight.shadow.bias = -0.0005;
    scene.add(keyLight);

    const fillLight = new THREE.DirectionalLight('#8ab4ff', 0.55);
    fillLight.position.set(-5, 1.5, 3);
    scene.add(fillLight);

    const rimLight = new THREE.DirectionalLight('#ffffff', 0.35);
    rimLight.position.set(0, -2, -5);
    scene.add(rimLight);

    const floor = new THREE.Mesh(
      new THREE.CircleGeometry(6, 64),
      new THREE.MeshStandardMaterial({ color: '#12121c', roughness: 1, metalness: 0 }),
    );
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = -1.9;
    floor.receiveShadow = true;
    scene.add(floor);

    function resize() {
      const w = viewport.clientWidth;
      const h = viewport.clientHeight;
      if (!w || !h) return;
      renderer.setSize(w, h, false);
      camera.aspect = w / h;
      const vFov = (camera.fov * Math.PI) / 180;
      const fitDistance = (FIT_WIDTH / 2) / (Math.tan(vFov / 2) * camera.aspect);
      const distance = Math.max(CAMERA_BASE_DISTANCE, fitDistance);
      camera.position.set(0, 0.35, distance);
      camera.updateProjectionMatrix();
    }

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

    if (!currentFrame) {
      rigRight.group.visible = false;
      rigLeft.group.visible = false;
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

    const pose = poseFromRawHands(
      currentFrame.right_hand,
      currentFrame.left_hand,
      currentFrame.letter || '',
    );

    const applyQuats = (rig, quats) =>
      rig.isGlb ? applyGlbBoneQuats(rig, quats) : applyBoneQuats(rig, quats);

    const offsets = [pose.right?.offset, pose.left?.offset].filter(Boolean);
    const center = new THREE.Vector3();
    if (offsets.length) {
      for (const o of offsets) center.add(o);
      center.divideScalar(offsets.length);
    }

    // Raw wrist Z (MediaPipe: negative = closer/maju, positive = farther/mundur)
    // Flip sign so +Z = maju ke kamera, -Z = mundur
    const rawZRight = currentFrame.right_hand?.[0]?.[2] != null
      ? -currentFrame.right_hand[0][2]
      : 0;
    const rawZLeft = currentFrame.left_hand?.[0]?.[2] != null
      ? -currentFrame.left_hand[0][2]
      : 0;

    if (pose.right) {
      applyQuats(rigRight, pose.right.quats);
      rigRight.group.position
        .copy(pose.right.offset)
        .sub(center)
        .multiplyScalar(HAND_SCALE);
      // Add subtle Z depth displacement from raw MediaPipe wrist Z
      rigRight.group.position.z += THREE.MathUtils.clamp(rawZRight * 4.0, -1.2, 1.2);
    }

    if (pose.left) {
      applyQuats(rigLeft, pose.left.quats);
      rigLeft.group.position
        .copy(pose.left.offset)
        .sub(center)
        .multiplyScalar(HAND_SCALE);
      rigLeft.group.position.z += THREE.MathUtils.clamp(rawZLeft * 4.0, -1.2, 1.2);
    }

    rigRight.group.visible = Boolean(pose.right);
    rigLeft.group.visible = Boolean(pose.left);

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
