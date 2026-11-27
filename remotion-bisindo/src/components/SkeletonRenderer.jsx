import React from 'react';
import { AbsoluteFill, useCurrentFrame } from 'remotion';

/**
 * SignLLM-style skeleton renderer
 * Renders pose keypoints as skeleton overlay
 */
export const SkeletonRenderer = ({ 
  keypoints, 
  width = 1920, 
  height = 1080,
  showBody = true,
  showHands = true,
  showFace = false,
  colors = {
    body: '#00ff88',
    leftHand: '#ff6b6b',
    rightHand: '#4ecdc4',
    face: '#ffe66d'
  }
}) => {
  if (!keypoints) return null;

  const { pose, left_hand, right_hand, face } = keypoints;

  // MediaPipe pose connections (body skeleton)
  const poseConnections = [
    [11, 12], [11, 13], [13, 15], [12, 14], [14, 16], // Arms
    [11, 23], [12, 24], [23, 24], // Torso
    [23, 25], [25, 27], [24, 26], [26, 28] // Legs
  ];

  // Hand connections (21 keypoints per hand)
  const handConnections = [
    [0, 1], [1, 2], [2, 3], [3, 4], // Thumb
    [0, 5], [5, 6], [6, 7], [7, 8], // Index
    [0, 9], [9, 10], [10, 11], [11, 12], // Middle
    [0, 13], [13, 14], [14, 15], [15, 16], // Ring
    [0, 17], [17, 18], [18, 19], [19, 20] // Pinky
  ];

  const drawKeypoint = (point, radius, color) => {
    if (!point) return null;
    const x = point[0] * width;
    const y = point[1] * height;
    return <circle cx={x} cy={y} r={radius} fill={color} />;
  };

  const drawConnection = (points, conn, strokeWidth, color) => {
    if (!points || !points[conn[0]] || !points[conn[1]]) return null;
    
    const p1 = points[conn[0]];
    const p2 = points[conn[1]];
    
    return (
      <line
        x1={p1[0] * width}
        y1={p1[1] * height}
        x2={p2[0] * width}
        y2={p2[1] * height}
        stroke={color}
        strokeWidth={strokeWidth}
        strokeLinecap="round"
      />
    );
  };

  return (
    <AbsoluteFill>
      <svg width={width} height={height} style={{ position: 'absolute' }}>
        {/* Body skeleton */}
        {showBody && pose && (
          <g>
            {poseConnections.map((conn, i) => (
              <React.Fragment key={`body-conn-${i}`}>
                {drawConnection(pose, conn, 4, colors.body)}
              </React.Fragment>
            ))}
            {pose.map((point, i) => (
              <React.Fragment key={`body-kp-${i}`}>
                {drawKeypoint(point, 5, colors.body)}
              </React.Fragment>
            ))}
          </g>
        )}

        {/* Left hand skeleton */}
        {showHands && left_hand && (
          <g>
            {handConnections.map((conn, i) => (
              <React.Fragment key={`lh-conn-${i}`}>
                {drawConnection(left_hand, conn, 3, colors.leftHand)}
              </React.Fragment>
            ))}
            {left_hand.map((point, i) => (
              <React.Fragment key={`lh-kp-${i}`}>
                {drawKeypoint(point, 4, colors.leftHand)}
              </React.Fragment>
            ))}
          </g>
        )}

        {/* Right hand skeleton */}
        {showHands && right_hand && (
          <g>
            {handConnections.map((conn, i) => (
              <React.Fragment key={`rh-conn-${i}`}>
                {drawConnection(right_hand, conn, 3, colors.rightHand)}
              </React.Fragment>
            ))}
            {right_hand.map((point, i) => (
              <React.Fragment key={`rh-kp-${i}`}>
                {drawKeypoint(point, 4, colors.rightHand)}
              </React.Fragment>
            ))}
          </g>
        )}

        {/* Face landmarks (optional) */}
        {showFace && face && (
          <g>
            {face.map((point, i) => (
              <React.Fragment key={`face-kp-${i}`}>
                {drawKeypoint(point, 1, colors.face)}
              </React.Fragment>
            ))}
          </g>
        )}
      </svg>
    </AbsoluteFill>
  );
};
