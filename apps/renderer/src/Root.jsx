import React from 'react';
import { Composition } from 'remotion';
import { VideoWithDataset } from './VideoWithDataset';
import { VideoWithoutDataset } from './VideoWithoutDataset';
import { EnhancedVideo } from './EnhancedVideo';
import { TikTokStyleVideo } from './TikTokStyleVideo';
import { SignLLMVideo } from './SignLLMVideo';
import { Isyara3D } from './Isyara3D';

export const RemotionRoot = () => {
  return (
    <>
      {/* Video chat ISYARA: frame dikirim lewat --props, durasi = jumlah frame. */}
      <Composition
        id="Isyara3D"
        component={Isyara3D}
        durationInFrames={1}
        fps={30}
        width={1280}
        height={720}
        defaultProps={{ frames: [] }}
        calculateMetadata={({ props }) => ({ durationInFrames: Math.max(1, props.frames.length) })}
      />
      <Composition
        id="WithDataset"
        component={VideoWithDataset}
        durationInFrames={90}
        fps={30}
        width={1920}
        height={1080}
        defaultProps={{
          text: 'HAI',
          imagePaths: {
            'H': 'H/image.jpg',
            'A': 'A/image.jpg',
            'I': 'I/image.jpg'
          }
        }}
      />
      <Composition
        id="WithoutDataset"
        component={VideoWithoutDataset}
        durationInFrames={150}
        fps={30}
        width={1920}
        height={1080}
        defaultProps={{
          text: 'Hello BISINDO'
        }}
      />
      <Composition
        id="Enhanced"
        component={EnhancedVideo}
        durationInFrames={330}
        fps={30}
        width={1920}
        height={1080}
        defaultProps={{
          text: 'INDONESIA',
          letters: ['I', 'N', 'D', 'O', 'N', 'E', 'S', 'I', 'A'],
          timing: [1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0],
          animationStyle: 'bounce',
          backgroundType: 'wave',
          backgroundColors: ['#1a1a2e', '#16213e'],
          showTitle: true,
          titleText: 'Belajar Fingerspelling'
        }}
      />
      <Composition
        id="TikTok"
        component={TikTokStyleVideo}
        durationInFrames={195}
        fps={30}
        width={1920}
        height={1080}
        defaultProps={{
          text: 'HAI',
          letters: ['H', 'A', 'I'],
          timing: [1.5, 1.5, 1.5],
          animationStyle: 'pop',
          backgroundType: 'particles',
          backgroundColors: ['#0a0a0a', '#1a1a2e'],
          showTitle: true,
          titleText: 'HAI 🤟',
          cycleSpeed: 3
        }}
      />
      {/* Render lama: keypointsFile & totalFrames dikirim lewat --props, Root.jsx tidak diubah. */}
      <Composition
        id="SignLLM"
        component={SignLLMVideo}
        durationInFrames={402}
        fps={30}
        width={1920}
        height={1080}
        calculateMetadata={({ props }) => ({ durationInFrames: Math.max(1, props.totalFrames) })}
        defaultProps={{
          word: 'HALLOSALAMATDATANG',
          totalFrames: 402,
          keypointsFile: 'keypoints_20261207_104302_bdefhkopquxyz.json',
          backgroundType: 'gradient',
          backgroundColors: ['#0a0a0a', '#1a1a2e'],
          showTitle: true,
          titleText: 'HALLOSALAMATDATANG - SignLLM Style 🤟'
        }}
      />
    </>
  );
};
