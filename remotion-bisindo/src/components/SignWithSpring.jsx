import React from 'react';
import { AbsoluteFill, Img, staticFile, useCurrentFrame, spring, interpolate } from 'remotion';

/**
 * Animated sign with smooth spring entrance and exit
 */
export const SignWithSpring = ({ 
  letter, 
  imagePath, 
  startFrame = 0, 
  durationInFrames = 30,
  style = 'bounce' // 'bounce', 'smooth', 'pop'
}) => {
  const frame = useCurrentFrame();
  const localFrame = frame - startFrame;
  
  // Don't render outside sequence
  if (localFrame < 0 || localFrame > durationInFrames) {
    return null;
  }
  
  // Entry animation (first 20% of duration)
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
  
  // Scale from 0.3 to 1.0
  const scale = interpolate(
    entryProgress,
    [0, 1],
    [0.3, 1],
    { extrapolateRight: 'clamp' }
  );
  
  // Opacity: fade in, hold, fade out
  const opacity = interpolate(
    localFrame,
    [0, entryDuration, exitStart, durationInFrames],
    [0, 1, 1, 0],
    { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' }
  );
  
  // Slight rotation for 'pop' style
  const rotation = style === 'pop' 
    ? interpolate(entryProgress, [0, 1], [-15, 0], { extrapolateRight: 'clamp' })
    : 0;
  
  return (
    <AbsoluteFill
      style={{
        justifyContent: 'center',
        alignItems: 'center',
        opacity
      }}
    >
      <div style={{
        transform: `scale(${scale}) rotate(${rotation}deg)`,
        width: '70%',
        height: '70%',
        display: 'flex',
        justifyContent: 'center',
        alignItems: 'center'
      }}>
        <Img 
          src={staticFile(imagePath)} 
          style={{ 
            maxWidth: '100%', 
            maxHeight: '100%', 
            objectFit: 'contain',
            filter: `brightness(${interpolate(entryProgress, [0, 1], [0.7, 1])})`,
          }} 
        />
      </div>
      
      {/* Letter label */}
      <div style={{
        position: 'absolute',
        bottom: '15%',
        fontSize: 80,
        fontWeight: 'bold',
        color: 'white',
        textShadow: '3px 3px 8px rgba(0,0,0,0.8)',
        fontFamily: 'Arial, sans-serif',
        opacity: interpolate(localFrame, [0, entryDuration], [0, 1], { extrapolateRight: 'clamp' })
      }}>
        {letter}
      </div>
    </AbsoluteFill>
  );
};
