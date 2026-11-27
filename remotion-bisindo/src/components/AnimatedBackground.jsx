import React from 'react';
import { AbsoluteFill, useCurrentFrame, interpolate } from 'remotion';

/**
 * Animated gradient background with motion
 */
export const AnimatedBackground = ({ 
  type = 'gradient', // 'gradient', 'particles', 'wave', 'solid'
  colors = ['#1a1a2e', '#16213e'], // primary, secondary
  motion = true
}) => {
  const frame = useCurrentFrame();
  
  if (type === 'solid') {
    return (
      <AbsoluteFill style={{ backgroundColor: colors[0] }} />
    );
  }
  
  if (type === 'gradient') {
    const gradientRotation = motion 
      ? interpolate(frame, [0, 900], [0, 360], { extrapolateRight: 'wrap' })
      : 135;
    
    return (
      <AbsoluteFill
        style={{
          background: `linear-gradient(${gradientRotation}deg, ${colors[0]}, ${colors[1]})`,
        }}
      />
    );
  }
  
  if (type === 'wave') {
    const waveOffset = motion ? frame * 2 : 0;
    
    return (
      <AbsoluteFill style={{ backgroundColor: colors[0], overflow: 'hidden' }}>
        <svg
          width="100%"
          height="100%"
          viewBox="0 0 1920 1080"
          preserveAspectRatio="xMidYMid slice"
        >
          <defs>
            <linearGradient id="waveGradient" x1="0%" y1="0%" x2="0%" y2="100%">
              <stop offset="0%" stopColor={colors[1]} stopOpacity="0.3" />
              <stop offset="100%" stopColor={colors[1]} stopOpacity="0.1" />
            </linearGradient>
          </defs>
          <path
            d={`M0,540 Q480,${440 + Math.sin(waveOffset * 0.01) * 100} 960,540 T1920,540 V1080 H0 Z`}
            fill="url(#waveGradient)"
          />
        </svg>
      </AbsoluteFill>
    );
  }
  
  if (type === 'particles') {
    const particles = Array.from({ length: 20 }, (_, i) => {
      const x = (i * 100) % 1920;
      const y = (i * 73) % 1080;
      const size = 3 + (i % 5);
      const speed = 0.5 + (i % 3) * 0.3;
      
      const posY = motion 
        ? (y + frame * speed) % 1080
        : y;
      
      return (
        <circle
          key={i}
          cx={x}
          cy={posY}
          r={size}
          fill="white"
          opacity={0.1 + (i % 3) * 0.1}
        />
      );
    });
    
    return (
      <AbsoluteFill style={{ backgroundColor: colors[0] }}>
        <svg width="100%" height="100%" viewBox="0 0 1920 1080">
          {particles}
        </svg>
      </AbsoluteFill>
    );
  }
  
  return <AbsoluteFill style={{ backgroundColor: colors[0] }} />;
};
