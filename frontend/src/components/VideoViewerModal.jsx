import React from 'react';
import HandViewer from './HandViewer';

/**
 * VideoViewerModal - Modal untuk menampilkan 3D hand animation
 * Read-only mode: hanya tampilkan video yang sudah di-generate
 */
export default function VideoViewerModal({
  videoData,
  bundle,
  onClose,
  onExport,
}) {
  const [currentFrame, setCurrentFrame] = React.useState(null);
  const [isPlaying, setIsPlaying] = React.useState(false);
  const [frameIndex, setFrameIndex] = React.useState(0);
  const [displayMode, setDisplayMode] = React.useState('mesh');
  const [exporting, setExporting] = React.useState(false);

  const frames = videoData?.frames || [];
  const word = videoData?.word || '';

  // Auto-play animation loop
  React.useEffect(() => {
    if (!isPlaying || frames.length === 0) return;

    const interval = setInterval(() => {
      setFrameIndex((prev) => {
        const next = (prev + 1) % frames.length;
        setCurrentFrame(frames[next]);
        return next;
      });
    }, 1000 / 30); // 30 FPS

    return () => clearInterval(interval);
  }, [isPlaying, frames]);

  const handlePlay = () => {
    if (frames.length === 0) return;
    setIsPlaying(true);
    if (frameIndex === 0) {
      setCurrentFrame(frames[0]);
    }
  };

  const handlePause = () => {
    setIsPlaying(false);
  };

  const handleStop = () => {
    setIsPlaying(false);
    setFrameIndex(0);
    setCurrentFrame(frames[0] || null);
  };

  const handleExport = async () => {
    if (onExport) {
      setExporting(true);
      try {
        await onExport(videoData);
      } finally {
        setExporting(false);
      }
    }
  };

  const handleTelemetry = () => {
    // Dummy for compatibility
  };

  const handleStatus = () => {
    // Dummy for compatibility
  };

  return (
    <div className="viewer-modal-backdrop" onClick={onClose}>
      <div className="viewer-modal" onClick={(e) => e.stopPropagation()}>
        <div className="viewer-modal-header">
          <div className="viewer-modal-title">
            🎬 Video Preview: {word}
          </div>
          <button className="viewer-modal-close" onClick={onClose}>
            ✕
          </button>
        </div>

        <div className="viewer-modal-body">
          <div style={{ flex: 1, position: 'relative', background: '#0a0a12' }}>
            <HandViewer
              bundle={bundle}
              currentFrame={currentFrame}
              displayMode={displayMode}
              onTelemetry={handleTelemetry}
              onStatus={handleStatus}
            />
          </div>

          <div className="viewer-sidebar">
            <div className="viewer-controls-section">
              <h4>Playback Controls</h4>
              <div className="viewer-controls">
                <button onClick={handlePlay} disabled={isPlaying || frames.length === 0}>
                  ▶️ Play
                </button>
                <button onClick={handlePause} disabled={!isPlaying}>
                  ⏸ Pause
                </button>
                <button onClick={handleStop} disabled={!isPlaying && frameIndex === 0}>
                  ⏹ Stop
                </button>
              </div>
              <div className="viewer-progress">
                <div className="viewer-progress-bar">
                  <div
                    className="viewer-progress-fill"
                    style={{ width: `${frames.length ? (frameIndex / frames.length) * 100 : 0}%` }}
                  />
                </div>
                <div className="viewer-progress-text">
                  Frame {frameIndex + 1} / {frames.length}
                </div>
              </div>
            </div>

            <div className="viewer-controls-section">
              <h4>Display Mode</h4>
              <div className="viewer-mode-buttons">
                {['mesh', 'lines', 'both'].map((mode) => (
                  <button
                    key={mode}
                    className={displayMode === mode ? 'active' : ''}
                    onClick={() => setDisplayMode(mode)}
                  >
                    {mode === 'mesh' ? '🤲 Mesh' : mode === 'lines' ? '🦴 Skeleton' : '🔀 Both'}
                  </button>
                ))}
              </div>
            </div>

            <div className="viewer-controls-section">
              <h4>Video Info</h4>
              <div className="viewer-info-grid">
                <div className="viewer-info-item">
                  <span className="label">Word:</span>
                  <span className="value">{word}</span>
                </div>
                <div className="viewer-info-item">
                  <span className="label">Total Frames:</span>
                  <span className="value">{frames.length}</span>
                </div>
                <div className="viewer-info-item">
                  <span className="label">Duration:</span>
                  <span className="value">{(frames.length / 30).toFixed(1)}s</span>
                </div>
                <div className="viewer-info-item">
                  <span className="label">FPS:</span>
                  <span className="value">30</span>
                </div>
              </div>
            </div>
          </div>
        </div>

        <div className="viewer-modal-footer">
          <div className="viewer-word-info">
            <div className="viewer-word-label">Generated Video</div>
            <div className="viewer-word-value">{word}</div>
          </div>

          <div className="viewer-actions">
            <button className="viewer-export-btn" onClick={handleExport} disabled={exporting}>
              {exporting ? '⏳ Exporting...' : '📥 Download MP4'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
