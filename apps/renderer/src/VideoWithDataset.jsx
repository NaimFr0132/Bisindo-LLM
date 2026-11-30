import React from 'react';
import { AbsoluteFill, Img, Sequence, staticFile } from 'remotion';

export const VideoWithDataset = ({ text, imagePaths }) => {
  const letters = text.toUpperCase().split('');
  const framesPerLetter = 30; // 1 detik per huruf (30fps)

  return (
    <AbsoluteFill style={{ backgroundColor: '#1a1a1a' }}>
      {letters.map((letter, index) => {
        const startFrame = index * framesPerLetter;
        const imagePath = imagePaths[letter];

        return (
          <Sequence
            key={index}
            from={startFrame}
            durationInFrames={framesPerLetter}
          >
            <AbsoluteFill style={{ justifyContent: 'center', alignItems: 'center' }}>
              {imagePath ? (
                <Img 
                  src={staticFile(imagePath)} 
                  style={{ maxWidth: '80%', maxHeight: '80%', objectFit: 'contain' }} 
                />
              ) : (
                <div style={{ color: 'white', fontSize: 120 }}>{letter}</div>
              )}
              <div style={{
                position: 'absolute',
                bottom: 100,
                color: 'white',
                fontSize: 60,
                fontWeight: 'bold',
                textShadow: '2px 2px 4px rgba(0,0,0,0.8)'
              }}>
                {letter}
              </div>
            </AbsoluteFill>
          </Sequence>
        );
      })}
    </AbsoluteFill>
  );
};
