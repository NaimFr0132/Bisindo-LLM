import React, { useEffect, useRef, useState } from 'react';
import { AbsoluteFill, useCurrentFrame, staticFile, delayRender, continueRender } from 'remotion';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

/**
 * ThreeJSHandRenderer - Render 3D hand mesh untuk Remotion video export.
 * 
 * Reuse logic dari frontend HandViewer tapi disesuaikan untuk offline rendering:
 * - Load GLB model sekali (di mount)
 * - Apply pose dari keypoints per frame
 * - Render ke canvas
 * - Canvas sebagai Remotion component
 */
export const ThreeJSHandRenderer = ({
  rightHandKeypoints = null,
  leftHandKeypoints = null,
  width = 1920,
  height = 1080,
  handScale = 1.0,
  cameraDistance = 7.5,
  showMesh = true,
  showSkeleton = false,
}) => {
  const canvasRef = useRef(null);
  const sceneRef = useRef(null);
  const [renderHandle] = useState(() => delayRender('ThreeJS-setup'));
  const [ready, setReady] = useState(false);
  const frame = useCurrentFrame();

  // Setup Three.js scene once
  useEffect(() => {
    if (!canvasRef.current) return;

    const canvas = canvasRef.current;
    
    // Renderer
    const renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      alpha: true,
      preserveDrawingBuffer: true,
    });
    renderer.setSize(width, height);
    renderer.setPixelRatio(1); // Fixed 1 untuk consistency
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    // Scene
    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#0a0a12');
    scene.fog = new THREE.Fog('#0a0a12', 14, 30);

    // Camera
    const camera = new THREE.PerspectiveCamera(38, width / height, 0.1, 100);
    camera.position.set(0, 0.35, cameraDistance);
    camera.lookAt(0, 0.25, 0);

    // Lights
    const hemi = new THREE.HemisphereLight('#ffffff', '#3a2a22', 1.1);
    hemi.position.set(0, 8, 0);
    scene.add(hemi);

    const ambient = new THREE.AmbientLight('#ffffff', 0.25);
    scene.add(ambient);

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

    // Floor
    const floor = new THREE.Mesh(
      new THREE.CircleGeometry(6, 64),
      new THREE.MeshStandardMaterial({ color: '#12121c', roughness: 1, metalness: 0 })
    );
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = -1.9;
    floor.receiveShadow = true;
    scene.add(floor);

    // Load GLB hand models
    const loader = new GLTFLoader();
    const modelPath = staticFile('hand.glb');

    loader.load(
      modelPath,
      (gltf) => {
        // Extract right and left hand rigs dari GLB
        const rigR = gltf.scene.getObjectByName('Rig.R') || gltf.scene.getObjectByName('RigR');
        const rigL = gltf.scene.getObjectByName('Rig.L') || gltf.scene.getObjectByName('RigL');

        if (rigR) {
          rigR.position.set(0.6, 0, 0);
          rigR.visible = true;
          scene.add(rigR);
        }
        if (rigL) {
          rigL.position.set(-0.6, 0, 0);
          rigL.visible = true;
          scene.add(rigL);
        }

        sceneRef.current = { scene, camera, renderer, rigR, rigL };
        setReady(true);
        continueRender(renderHandle);
      },
      undefined,
      (error) => {
        console.error('Failed to load GLB:', error);
        // Fallback: continue tanpa model (render empty scene)
        sceneRef.current = { scene, camera, renderer, rigR: null, rigL: null };
        setReady(true);
        continueRender(renderHandle);
      }
    );

    return () => {
      renderer.dispose();
    };
  }, [width, height, cameraDistance, renderHandle]);

  // Update pose per frame
  useEffect(() => {
    if (!ready || !sceneRef.current) return;

    const { scene, camera, renderer, rigR, rigL } = sceneRef.current;

    // TODO: Apply pose dari rightHandKeypoints & leftHandKeypoints
    // Ini butuh retargeting logic (convert keypoints → bone quaternions)
    // Untuk demo, skip retargeting (tangan tampil di rest pose)

    // Render frame
    renderer.render(scene, camera);
  }, [frame, ready, rightHandKeypoints, leftHandKeypoints]);

  return (
    <AbsoluteFill>
      <canvas
        ref={canvasRef}
        width={width}
        height={height}
        style={{
          width: '100%',
          height: '100%',
          objectFit: 'contain',
        }}
      />
    </AbsoluteFill>
  );
};
