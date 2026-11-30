import React from 'react';
import { Sequence, AbsoluteFill } from 'remotion';
import { SignWithMultiFrame } from './components/SignWithMultiFrame';
import { AnimatedBackground } from './components/AnimatedBackground';
import { KineticText } from './components/KineticText';

/**
 * TikTok-style video with multi-frame animation (stop-motion effect)
 */
export const TikTokStyleVideo = ({ 
  text = 'HAI',
  letters = ['H', 'A', 'I'],
  timing = [1.5, 1.5, 1.5],
  animationStyle = 'pop',
  backgroundType = 'particles',
  backgroundColors = ['#0a0a0a', '#1a1a2e'],
  showTitle = true,
  titleText = null,
  cycleSpeed = 3 // frames per image change (lower = faster cycling)
}) => {
  const fps = 30;
  
  // Build image paths for each letter
  const getImagePaths = (letter) => {
    return Array.from({ length: 8 }, (_, i) => `multi/${letter}/${i}.jpg`);
  };
  
  // Calculate sequences
  let currentFrame = 0;
  const sequences = letters.map((letter, i) => {
    const durationInFrames = Math.floor(timing[i] * fps);
    const startFrame = currentFrame;
    currentFrame += durationInFrames;
    
    return {
      letter,
      imagePaths: getImagePaths(letter),
      startFrame,
      durationInFrames
    };
  });
  
  const totalDuration = currentFrame;
  const titleDuration = showTitle ? 60 : 0;
  
  return (
    <AbsoluteFill>
      {/* Background */}
      <AnimatedBackground 
        type={backgroundType} 
        colors={backgroundColors}
        motion={true}
      />
      
      {/* Title */}
      {showTitle && (
        <Sequence from={0} durationInFrames={titleDuration}>
          <KineticText
            text={titleText || `${text} 🤟`}
            style="bounce"
            fontSize={72}
            color="#00ff88"
            position="top"
          />
        </Sequence>
      )}
      
      {/* Multi-frame sign animations */}
      {sequences.map((seq, i) => (
        <Sequence 
          key={i}
          from={titleDuration + seq.startFrame} 
          durationInFrames={seq.durationInFrames}
        >
          <SignWithMultiFrame
            letter={seq.letter}
            imagePaths={seq.imagePaths}
            startFrame={0}
            durationInFrames={seq.durationInFrames}
            style={animationStyle}
            cycleSpeed={cycleSpeed}
          />
        </Sequence>
      ))}
      
      {/* Bottom text - typewriter effect */}
      <Sequence from={titleDuration} durationInFrames={totalDuration}>
        <KineticText
          text={text}
          style="wave"
          fontSize={90}
          color="white"
          position="bottom"
          startFrame={0}
          durationInFrames={totalDuration}
        />
      </Sequence>
    </AbsoluteFill>
  );
};
