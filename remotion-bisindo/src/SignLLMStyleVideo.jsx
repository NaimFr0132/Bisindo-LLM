import React from 'react';
import { Sequence, AbsoluteFill, staticFile } from 'remotion';
import { SkeletonRenderer } from './components/SkeletonRenderer';
import { AnimatedBackground } from './components/AnimatedBackground';
import { KineticText } from './components/KineticText';

/**
 * SignLLM-Style Video with Interpolated Keypoints
 * Smooth skeleton animation from pose interpolation
 */
export const SignLLMStyleVideo = ({ 
  word = 'HAI',
  keypointsSequence = [], // Array of keypoint frames from interpolation
  backgroundType = 'gradient',
  backgroundColors = ['#0a0a0a', '#1a1a2e'],
  showTitle = true,
  titleText = null,
  showSkeleton = true,
  showOriginalImages = false, // Overlay original images behind skeleton
  imagePaths = [] // Paths to original images for each letter
}) => {
  const fps = 30;
  const totalFrames = keypointsSequence.length;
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
            text={titleText || `${word} - SignLLM Style`}
            style="fadeUp"
            fontSize={64}
            color="#00ff88"
            position="top"
          />
        </Sequence>
      )}

      {/* Main sequence: interpolated keypoints */}
      <Sequence from={titleDuration} durationInFrames={totalFrames}>
        <KeypointSequenceRenderer 
          keypointsSequence={keypointsSequence}
          showSkeleton={showSkeleton}
        />
      </Sequence>

      {/* Bottom text */}
      <Sequence from={titleDuration} durationInFrames={totalFrames}>
        <KineticText
          text={word}
          style="wave"
          fontSize={90}
          color="white"
          position="bottom"
          startFrame={0}
          durationInFrames={totalFrames}
        />
      </Sequence>
    </AbsoluteFill>
  );
};

/**
 * Renders sequence of keypoint frames
 */
const KeypointSequenceRenderer = ({ keypointsSequence, showSkeleton }) => {
  const frame = useCurrentFrame();
  
  // Get keypoints for current frame
  const currentKeypoints = keypointsSequence[frame] || keypointsSequence[0];
  
  if (!currentKeypoints) {
    return null;
  }

  return (
    <AbsoluteFill>
      {showSkeleton && (
        <SkeletonRenderer 
          keypoints={currentKeypoints}
          showBody={true}
          showHands={true}
          showFace={false}
          colors={{
            body: '#00ff88',
            leftHand: '#ff6b6b',
            rightHand: '#4ecdc4'
          }}
        />
      )}
    </AbsoluteFill>
  );
};
