import React from 'react';
import { AbsoluteFill, Sequence, useCurrentFrame } from 'remotion';

export const VideoWithoutDataset = ({ text }) => {
  const frame = useCurrentFrame();
  const words = text.split(' ');
  const framesPerWord = 60; // 2 detik per kata

  return (
    <AbsoluteFill style={{ 
      backgroundColor: '#0a0a0a',
      justifyContent: 'center',
      alignItems: 'center'
    }}>
      {words.map((word, index) => {
        const startFrame = index * framesPerWord;
        
        return (
          <Sequence
            key={index}
            from={startFrame}
            durationInFrames={framesPerWord}
          >
            <AbsoluteFill style={{ 
              justifyContent: 'center', 
              alignItems: 'center',
              flexDirection: 'column',
              gap: 40
            }}>
              <div style={{
                color: '#00ff88',
                fontSize: 120,
                fontWeight: 'bold',
                textAlign: 'center',
                fontFamily: 'Arial, sans-serif'
              }}>
                {word}
              </div>
              <div style={{
                color: '#888',
                fontSize: 40,
                textAlign: 'center'
              }}>
                BISINDO Sign Language
              </div>
            </AbsoluteFill>
          </Sequence>
        );
      })}
    </AbsoluteFill>
  );
};
