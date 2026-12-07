import React, { useState, useEffect } from 'react';
import { Sequence, AbsoluteFill, useCurrentFrame, staticFile, continueRender, delayRender } from 'remotion';
import { SkeletonRenderer } from './components/SkeletonRenderer';
import { AnimatedBackground } from './components/AnimatedBackground';

/**
 * SignLLM-Style Video - Loads keypoints from JSON
 */
export const SignLLMVideo = ({ 
  word = 'HAI',
  keypointsFile = 'keypoints_hai.json',
  backgroundType = 'gradient',
  backgroundColors = ['#0a0a0a', '#1a1a2e'],
}) => {
  const [keypointsData, setKeypointsData] = useState(null);
  const [handle] = useState(() => delayRender());

  // Load keypoints data using staticFile + fetch
  useEffect(() => {
    const loadKeypoints = async () => {
      try {
        const url = staticFile(keypointsFile);
        const response = await fetch(url);
        if (!response.ok) {
          throw new Error(`HTTP ${response.status}`);
        }
        const data = await response.json();
        setKeypointsData(data);
        continueRender(handle);
      } catch (e) {
        console.error('Failed to load keypoints:', keypointsFile, e);
        setKeypointsData(null);
        continueRender(handle);
      }
    };
    loadKeypoints();
  }, [keypointsFile, handle]);

  if (!keypointsData) {
    return (
      <AbsoluteFill style={{ backgroundColor: '#000', justifyContent: 'center', alignItems: 'center' }}>
        <div style={{ color: 'white', fontSize: 48 }}>
          Error loading keypoints: {keypointsFile}
        </div>
      </AbsoluteFill>
    );
  }

  const totalFrames = keypointsData.totalFrames;

  return (
    <AbsoluteFill>
      {/* Background */}
      <AnimatedBackground 
        type={backgroundType} 
        colors={backgroundColors}
        motion={true}
      />

      {/* Skeleton animation — full duration, no title offset */}
      <Sequence from={0} durationInFrames={totalFrames}>
        <SkeletonAnimation 
          frames={keypointsData.frames}
        />
      </Sequence>
    </AbsoluteFill>
  );
};

/**
 * Animated skeleton from interpolated frames
 */
const SkeletonAnimation = ({ frames }) => {
  const frame = useCurrentFrame();
  const currentFrame = frames[Math.min(frame, frames.length - 1)];

  if (!currentFrame) return null;

  // Convert to SkeletonRenderer format
  const keypoints = {
    right_hand: currentFrame.right_hand,
    left_hand: currentFrame.left_hand,
    pose: null,
    face: null
  };

  return (
    <SkeletonRenderer 
      keypoints={keypoints}
      showBody={false}
      showHands={true}
      showFace={false}
      colors={{
        rightHand: '#00ff88',
        leftHand: '#ff6b6b'
      }}
    />
  );
};
