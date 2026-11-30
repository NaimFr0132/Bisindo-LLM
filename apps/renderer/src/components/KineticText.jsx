import React from 'react';
import { AbsoluteFill, useCurrentFrame, interpolate, spring } from 'remotion';

/**
 * Kinetic typography with multiple animation styles
 */
export const KineticText = ({ 
  text, 
  startFrame = 0,
  durationInFrames = 60,
  style = 'fadeUp', // 'fadeUp', 'typewriter', 'bounce', 'glitch', 'wave'
  fontSize = 72,
  color = 'white',
  position = 'top' // 'top', 'bottom', 'center'
}) => {
  const frame = useCurrentFrame();
  const localFrame = frame - startFrame;
  
  if (localFrame < 0 || localFrame > durationInFrames) {
    return null;
  }
  
  const words = text.split(' ');
  
  const getPositionStyle = () => {
    const base = {
      display: 'flex',
      width: '100%',
      justifyContent: 'center',
      alignItems: 'center',
      padding: '0 100px',
      textAlign: 'center'
    };
    
    if (position === 'top') return { ...base, top: '10%', position: 'absolute' };
    if (position === 'bottom') return { ...base, bottom: '10%', position: 'absolute' };
    return base; // center
  };
  
  // Fade Up style
  if (style === 'fadeUp') {
    const progress = spring({
      frame: localFrame,
      fps: 30,
      config: { damping: 20 }
    });
    
    const y = interpolate(progress, [0, 1], [50, 0]);
    const opacity = interpolate(progress, [0, 1], [0, 1]);
    
    return (
      <AbsoluteFill style={getPositionStyle()}>
        <div style={{
          fontSize,
          color,
          fontWeight: 'bold',
          fontFamily: 'Arial, sans-serif',
          textShadow: '2px 2px 10px rgba(0,0,0,0.8)',
          transform: `translateY(${y}px)`,
          opacity
        }}>
          {text}
        </div>
      </AbsoluteFill>
    );
  }
  
  // Typewriter style
  if (style === 'typewriter') {
    const charsToShow = Math.floor(interpolate(
      localFrame,
      [0, durationInFrames * 0.6],
      [0, text.length],
      { extrapolateRight: 'clamp' }
    ));
    
    return (
      <AbsoluteFill style={getPositionStyle()}>
        <div style={{
          fontSize,
          color,
          fontWeight: 'bold',
          fontFamily: 'monospace',
          textShadow: '2px 2px 10px rgba(0,0,0,0.8)',
        }}>
          {text.slice(0, charsToShow)}
          {charsToShow < text.length && (
            <span style={{ opacity: (localFrame % 20) < 10 ? 1 : 0 }}>|</span>
          )}
        </div>
      </AbsoluteFill>
    );
  }
  
  // Bounce style (word by word)
  if (style === 'bounce') {
    return (
      <AbsoluteFill style={getPositionStyle()}>
        <div style={{ display: 'flex', gap: 20, flexWrap: 'wrap', justifyContent: 'center' }}>
          {words.map((word, i) => {
            const wordStartFrame = i * 8;
            const wordProgress = spring({
              frame: Math.max(0, localFrame - wordStartFrame),
              fps: 30,
              config: { damping: 10, mass: 0.5 }
            });
            
            const scale = interpolate(wordProgress, [0, 1], [0.3, 1], { extrapolateRight: 'clamp' });
            const opacity = interpolate(wordProgress, [0, 1], [0, 1], { extrapolateRight: 'clamp' });
            
            return (
              <span
                key={i}
                style={{
                  fontSize,
                  color,
                  fontWeight: 'bold',
                  fontFamily: 'Arial, sans-serif',
                  textShadow: '2px 2px 10px rgba(0,0,0,0.8)',
                  transform: `scale(${scale})`,
                  opacity,
                  display: 'inline-block'
                }}
              >
                {word}
              </span>
            );
          })}
        </div>
      </AbsoluteFill>
    );
  }
  
  // Wave style (letters animate in sequence)
  if (style === 'wave') {
    const letters = text.split('');
    
    return (
      <AbsoluteFill style={getPositionStyle()}>
        <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap', justifyContent: 'center' }}>
          {letters.map((letter, i) => {
            const letterDelay = i * 2;
            const y = Math.sin((localFrame - letterDelay) * 0.2) * 10;
            const opacity = interpolate(
              localFrame,
              [letterDelay, letterDelay + 10],
              [0, 1],
              { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' }
            );
            
            return (
              <span
                key={i}
                style={{
                  fontSize,
                  color,
                  fontWeight: 'bold',
                  fontFamily: 'Arial, sans-serif',
                  textShadow: '2px 2px 10px rgba(0,0,0,0.8)',
                  transform: `translateY(${y}px)`,
                  opacity,
                  display: 'inline-block'
                }}
              >
                {letter === ' ' ? '\u00A0' : letter}
              </span>
            );
          })}
        </div>
      </AbsoluteFill>
    );
  }
  
  // Default: simple fade
  const opacity = interpolate(localFrame, [0, 15], [0, 1], { extrapolateRight: 'clamp' });
  
  return (
    <AbsoluteFill style={getPositionStyle()}>
      <div style={{
        fontSize,
        color,
        fontWeight: 'bold',
        fontFamily: 'Arial, sans-serif',
        textShadow: '2px 2px 10px rgba(0,0,0,0.8)',
        opacity
      }}>
        {text}
      </div>
    </AbsoluteFill>
  );
};
