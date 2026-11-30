import React from 'react';
import { Sequence, AbsoluteFill } from 'remotion';
import { SignWithSpring } from './components/SignWithSpring';
import { AnimatedBackground } from './components/AnimatedBackground';
import { KineticText } from './components/KineticText';

/**
 * Enhanced video with smooth animations
 * Generated composition for fingerspelling with effects
 */
export const EnhancedVideo = ({ 
  text = 'HAI',
  letters = ['H', 'A', 'I'],
  timing = [1.0, 1.0, 1.0], // seconds per letter
  animationStyle = 'bounce', // 'bounce', 'smooth', 'pop'
  backgroundType = 'gradient',
  backgroundColors = ['#1a1a2e', '#16213e'],
  showTitle = true,
  titleText = null
}) => {
  const fps = 30;
  
  // Calculate frame timings
  let currentFrame = 0;
  const sequences = letters.map((letter, i) => {
    const durationInFrames = Math.floor(timing[i] * fps);
    const startFrame = currentFrame;
    currentFrame += durationInFrames;
    
    return {
      letter,
      imagePath: `${letter}/image.jpg`,
      startFrame,
      durationInFrames
    };
  });
  
  const totalDuration = currentFrame;
  const titleDuration = showTitle ? 60 : 0; // 2 seconds for title
  
  return (
    <AbsoluteFill>
      {/* Background layer */}
      <AnimatedBackground 
        type={backgroundType} 
        colors={backgroundColors}
        motion={true}
      />
      
      {/* Title sequence */}
      {showTitle && (
        <Sequence from={0} durationInFrames={titleDuration}>
          <KineticText
            text={titleText || `Belajar BISINDO: ${text}`}
            style="fadeUp"
            fontSize={64}
            color="#00ff88"
            position="top"
          />
        </Sequence>
      )}
      
      {/* Sign sequences with smooth animations */}
      {sequences.map((seq, i) => (
        <Sequence 
          key={i}
          from={titleDuration + seq.startFrame} 
          durationInFrames={seq.durationInFrames}
        >
          <SignWithSpring
            letter={seq.letter}
            imagePath={seq.imagePath}
            startFrame={0}
            durationInFrames={seq.durationInFrames}
            style={animationStyle}
          />
        </Sequence>
      ))}
      
      {/* Bottom text - word being spelled */}
      <Sequence from={titleDuration} durationInFrames={totalDuration}>
        <KineticText
          text={text}
          style="bounce"
          fontSize={80}
          color="white"
          position="bottom"
          startFrame={0}
          durationInFrames={totalDuration}
        />
      </Sequence>
    </AbsoluteFill>
  );
};
