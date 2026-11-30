import React from 'react';
import { AbsoluteFill, Img, staticFile, useCurrentFrame, spring, interpolate } from 'remotion';

/**
 * Animated sign with multi-frame cycling (stop-motion effect)
 * Uses multiple images per letter to create illusion of movement
 */
export const SignWithMultiFrame = ({ 
  letter, 
  imagePaths = [], // array of image paths for this letter
  startFrame = 0, 
  durationInFrames = 30,
  cycleSpeed = 3, // frames per image
  style = 'bounce'
}) => {
  const frame = useCurrentFrame();
  const localFrame = frame - startFrame;
  
  if (localFrame < 0 || localFrame > durationInFrames || imagePaths.length === 0) {
    return null;
  }
  
  // Cycle through images
  const imageIndex = Math.floor(localFrame / cycleSpeed) % imagePaths.length;
  const currentImage = imagePaths[imageIndex];
  
  // Entry animation
  const entryDuration = Math.floor(durationInFrames * 0.2);
  const exitStart = Math.floor(durationInFrames * 0.8);
  
  const entryConfig = {
    bounce: { damping: 12, mass: 0.5 },
    smooth: { damping: 20, mass: 1 },
    pop: { damping: 8, mass: 0.3 }
  }[style];
  
  const entryProgress = spring({
    frame: localFrame,
    fps: 30,
    config: entryConfig,
    durationInFrames: entryDuration
  });
  
  const scale = interpolate(entryProgress, [0, 1], [0.3, 1], { extrapolateRight: 'clamp' });
  const opacity = interpolate(
    localFrame,
    [0, entryDuration, exitStart, durationInFrames],
    [0, 1, 1, 0],
    { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' }
  );
  
  // Ken Burns effect (subtle zoom + pan)
  const kenBurnsScale = interpolate(
    localFrame,
    [0, durationInFrames],
    [1.0, 1.1],
    { extrapolateRight: 'clamp' }
  );
  
  const kenBurnsPan = interpolate(
    localFrame,
    [0, durationInFrames],
    [0, -20],
    { extrapolateRight: 'clamp' }
  );
  
  return (
    <AbsoluteFill
      style={{
        justifyContent: 'center',
        alignItems: 'center',
        opacity
      }}
    >
      <div style={{
        transform: `scale(${scale})`,
        width: '80%',
        height: '80%',
        display: 'flex',
        justifyContent: 'center',
        alignItems: 'center',
        overflow: 'hidden'
      }}>
        <Img 
          src={staticFile(currentImage)}
          style={{ 
            maxWidth: '100%', 
            maxHeight: '100%', 
            objectFit: 'contain',
            transform: `scale(${kenBurnsScale}) translateX(${kenBurnsPan}px)`,
            filter: `brightness(${interpolate(entryProgress, [0, 1], [0.7, 1])})`,
          }} 
        />
      </div>
      
      {/* Letter label with glow */}
      <div style={{
        position: 'absolute',
        bottom: '15%',
        fontSize: 80,
        fontWeight: 'bold',
        color: 'white',
        textShadow: '0 0 20px rgba(255,255,255,0.8), 3px 3px 8px rgba(0,0,0,0.8)',
        fontFamily: 'Arial, sans-serif',
        opacity: interpolate(localFrame, [0, entryDuration], [0, 1], { extrapolateRight: 'clamp' })
      }}>
        {letter}
      </div>
    </AbsoluteFill>
  );
};
