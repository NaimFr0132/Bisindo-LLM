import React, { useCallback, useEffect, useRef, useState } from 'react';
import HandViewer from './components/HandViewer.jsx';
import SettingsModal, { EMPTY_SETTINGS, STORAGE_KEY, loadLlmSettings } from './components/SettingsModal.jsx';
import { pickVariant } from './retarget.js';

const INITIAL_TELEMETRY = {
  handMode: 'idle',
  rightActive: false,
  leftActive: false,
  depthRight: 0,
  depthLeft: 0,
  directionRight: '—',
  directionLeft: '—',
  wristDegRight: [0, 0, 0],
  wristDegLeft: [0, 0, 0],
};

function wsUrl(path) {
  const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${proto}//${window.location.host}${path}`;
}

export default function App() {
  const [bundle, setBundle] = useState(null);
  const [word, setWord] = useState('SAYA');
  const [speed, setSpeed] = useState(1);
  const [displayMode, setDisplayMode] = useState('mesh');

  const [wsConnected, setWsConnected] = useState(false);
  const [streaming, setStreaming] = useState(false);
  const [paused, setPaused] = useState(false);
  const [currentFrame, setCurrentFrame] = useState(null);
  const [hud, setHud] = useState({ letter: '—', phase: '—', frame: 0, totalFrames: 0 });
  const [telemetry, setTelemetry] = useState(INITIAL_TELEMETRY);
  const [status, setStatus] = useState({ text: 'Memuat bundle keypoint...', level: '' });

  // SignLLM Planner
  const [planResult, setPlanResult] = useState(null);
  const [planning, setPlanning] = useState(false);

  // Session Recorder
  const [recording, setRecording] = useState(false);
  const [recordedFrames, setRecordedFrames] = useState([]);
  const recordingRef = useRef(false);
  recordingRef.current = recording;

  // LLM Settings (persisted in localStorage until deleted)
  const [llmSettings, setLlmSettings] = useState(() => loadLlmSettings());
  const [settingsOpen, setSettingsOpen] = useState(false);

  const wsRef = useRef(null);
  const replayTimerRef = useRef(null);

  const setStatusMsg = useCallback((text, level = '') => {
    setStatus({ text, level });
  }, []);

  // Load keypoint bundle for canonical bone lengths & offsets
  useEffect(() => {
    let active = true;
    fetch('/bisindo_keypoints_all.json')
      .then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.json();
      })
      .then((data) => {
        if (!active) return;
        setBundle(data);
        const count = Object.keys(data.letters || {}).length;
        setStatusMsg(`Bundle siap (${count} huruf)`, 'ok');
      })
      .catch((err) => {
        if (!active) return;
        setStatusMsg(`Gagal memuat bundle: ${err.message}`, 'err');
      });
    return () => {
      active = false;
    };
  }, [setStatusMsg]);

  // WebSocket connection to FastAPI /ws/keypoints
  const connectWs = useCallback(() => {
    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) return;
    const ws = new WebSocket(wsUrl('/ws/keypoints'));
    wsRef.current = ws;

    ws.onopen = () => {
      setWsConnected(true);
    };

    ws.onclose = () => {
      setWsConnected(false);
      setStreaming(false);
      setPaused(false);
    };

    ws.onerror = () => {
      setWsConnected(false);
    };

    ws.onmessage = (ev) => {
      try {
        const msg = JSON.parse(ev.data);
        if (msg.type === 'start') {
          setStreaming(true);
          setPaused(false);
          setHud({ letter: '—', phase: 'start', frame: 0, totalFrames: msg.totalFrames || 0 });
          setStatusMsg(`Streaming "${msg.word}" (${msg.totalFrames} frame)`, 'ok');
        } else if (msg.type === 'frame') {
          setCurrentFrame(msg);
          setHud({
            letter: msg.letter || '—',
            phase: msg.phase || '—',
            frame: (msg.frame ?? 0) + 1,
            totalFrames: msg.totalFrames || 0,
          });
          if (recordingRef.current) {
            setRecordedFrames((prev) => [
              ...prev,
              {
                frame: msg.frame,
                letter: msg.letter,
                phase: msg.phase,
                right_hand: msg.right_hand,
                left_hand: msg.left_hand,
              },
            ]);
          }
        } else if (msg.type === 'done') {
          setStreaming(false);
          setPaused(false);
          setStatusMsg(`Selesai memutar "${msg.word}"`, 'ok');
          
          // NEW: Trigger compile jika sedang export
          if (capturingRef.current && capturedFramesRef.current.length > 0) {
            setStatusMsg('Memproses captured frames...', 'warn');
            capturingRef.current = false; // Stop capturing -> triggers compile useEffect
          }
        } else if (msg.type === 'stopped') {
          setStreaming(false);
          setPaused(false);
          setStatusMsg('Dihentikan', '');
        } else if (msg.type === 'error') {
          setStreaming(false);
          setStatusMsg(msg.message || 'Error stream', 'err');
        }
      } catch {
        // ignore malformed json
      }
    };
  }, [setStatusMsg]);

  useEffect(() => {
    connectWs();
    return () => {
      if (replayTimerRef.current) clearInterval(replayTimerRef.current);
      wsRef.current?.close();
    };
  }, [connectWs]);

  const sendWs = (payload) => {
    if (!wsRef.current || wsRef.current.readyState !== WebSocket.OPEN) {
      connectWs();
      setStatusMsg('Menghubungkan WebSocket...', 'warn');
      return false;
    }
    wsRef.current.send(JSON.stringify(payload));
    return true;
  };

  // SignLLM Gesture Planner + WebSocket Stream
  const handlePlay = async () => {
    if (paused && streaming) {
      if (sendWs({ action: 'resume' })) setPaused(false);
      return;
    }

    const rawText = word.trim() || 'SAYA';
    setPlanning(true);
    let streamText = rawText;

    try {
      const res = await fetch('/api/plan', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          text: rawText,
          api_key: llmSettings.apiKey || null,
          provider: llmSettings.provider || 'auto',
          base_url: llmSettings.baseUrl || null,
          model: llmSettings.model || null,
        }),
      });
      const plan = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(plan.detail || `Planner gagal (HTTP ${res.status})`);
      setPlanResult(plan);
      if (plan.corrected) streamText = plan.corrected;
    } catch (err) {
      // Tanpa rencana pengganti: tampilkan error, jangan putar teks mentah.
      setStatusMsg(err.message, 'err');
      return;
    } finally {
      setPlanning(false);
    }

    const sent = sendWs({
      action: 'stream',
      text: streamText,
      hold_frames: 18,
      transition_frames: 14,
      mode: 'smooth',
      speed,
      fps: 30,
    });

    if (!sent && bundle) {
      const letters = streamText.toUpperCase().replace(/[^A-Z]/g, '').split('');
      const frames = [];
      for (const ch of letters) {
        const v = pickVariant(bundle, ch);
        if (!v) continue;
        const r = (v.hands || []).find((h) => h.handedness === 'Right')?.keypoints || null;
        const l = (v.hands || []).find((h) => h.handedness === 'Left')?.keypoints || null;
        for (let f = 0; f < 18; f++) {
          frames.push({ letter: ch, phase: 'hold', right_hand: r, left_hand: l });
        }
      }
      if (frames.length) {
        if (replayTimerRef.current) clearInterval(replayTimerRef.current);
        let idx = 0;
        setStatusMsg(`Mode lokal (WS offline): memutar "${streamText}"`, 'warn');
        replayTimerRef.current = setInterval(() => {
          if (idx >= frames.length) {
            clearInterval(replayTimerRef.current);
            replayTimerRef.current = null;
            setStatusMsg('Selesai (mode lokal)', 'ok');
            return;
          }
          const fr = frames[idx];
          setCurrentFrame(fr);
          setHud({
            letter: fr.letter,
            phase: fr.phase,
            frame: idx + 1,
            totalFrames: frames.length,
          });
          idx += 1;
        }, Math.round(1000 / (30 * speed)));
      }
    }
  };

  const handlePause = () => {
    if (!streaming) return;
    if (paused) {
      if (sendWs({ action: 'resume' })) setPaused(false);
    } else {
      if (sendWs({ action: 'pause' })) setPaused(true);
    }
  };

  const handleStop = () => {
    if (replayTimerRef.current) {
      clearInterval(replayTimerRef.current);
      replayTimerRef.current = null;
    }
    sendWs({ action: 'stop' });
    setCurrentFrame(null);
    setHud({ letter: '—', phase: '—', frame: 0, totalFrames: 0 });
  };

  const handleSpeedChange = (val) => {
    const num = Number(val);
    setSpeed(num);
    if (wsRef.current?.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify({ action: 'speed', speed: num }));
    }
  };

  // Session Recorder actions
  const toggleRecord = () => {
    if (recording) {
      setRecording(false);
      setStatusMsg(`Rekaman berhenti (${recordedFrames.length} frame tersimpan)`, 'ok');
    } else {
      setRecordedFrames([]);
      setRecording(true);
      setStatusMsg('Merekam sesi gerakan...', 'warn');
    }
  };

  const handleReplaySession = () => {
    if (!recordedFrames.length) return;
    if (replayTimerRef.current) clearInterval(replayTimerRef.current);
    let idx = 0;
    setStatusMsg(`Memutar ulang rekaman (${recordedFrames.length} frame)`, 'ok');
    replayTimerRef.current = setInterval(() => {
      if (idx >= recordedFrames.length) {
        clearInterval(replayTimerRef.current);
        replayTimerRef.current = null;
        setStatusMsg('Replay selesai', 'ok');
        return;
      }
      const fr = recordedFrames[idx];
      setCurrentFrame(fr);
      setHud({
        letter: fr.letter || '—',
        phase: `replay (${fr.phase || 'hold'})`,
        frame: idx + 1,
        totalFrames: recordedFrames.length,
      });
      idx += 1;
    }, Math.round(1000 / (30 * speed)));
  };

  const handleDownloadSession = () => {
    if (!recordedFrames.length) return;
    const blob = new Blob([JSON.stringify({ word, frames: recordedFrames }, null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `bisindo_session_${Date.now()}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  // Video Exporter - Auto capture dan compile
  const [exporting, setExporting] = useState(false);
  const [exportedVideo, setExportedVideo] = useState(null);
  const [capturedFrames, setCapturedFrames] = useState([]);
  const capturingRef = useRef(false);
  const capturedFramesRef = useRef([]); // NEW: Ref untuk avoid re-render loop
  
  // Sync state ke ref
  useEffect(() => {
    capturedFramesRef.current = capturedFrames;
  }, [capturedFrames]);
  
  // Frame capture callback
  const handleFrameCapture = useCallback((dataUrl) => {
    if (capturingRef.current) {
      setCapturedFrames(prev => [...prev, dataUrl]);
    }
  }, []);

  // Auto export: play animation + capture + compile
  const handleExportVideo = async () => {
    setExporting(true);
    setExportedVideo(null);
    setCapturedFrames([]);
    capturingRef.current = true;
    
    const targetWord = word.trim() || 'SAYA';
    setStatusMsg(`Memulai ekspor video untuk "${targetWord}"...`, 'warn');
    
    // Start streaming with capture enabled
    const streamText = targetWord;
    const sent = sendWs({
      action: 'stream',
      text: streamText,
      hold_frames: 18,
      transition_frames: 14,
      mode: 'smooth',
      speed: 1,
      fps: 30,
    });
    
    if (!sent) {
      setStatusMsg('WebSocket offline, tidak bisa export', 'err');
      setExporting(false);
      capturingRef.current = false;
      return;
    }
    
    // Wait for streaming to complete, then compile
    // Stream completion akan trigger di wsRef.onmessage type='done'
  };
  
  // Handle stream done untuk compile video
  const compileVideoFromCapture = useCallback(async () => {
    if (!capturingRef.current || capturedFrames.length === 0) return;
    
    capturingRef.current = false;
    setStatusMsg(`Kompilasi ${capturedFrames.length} frames...`, 'warn');
    
    try {
      const res = await fetch('/api/compile-video', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          word: word.trim() || 'SAYA',
          frames: capturedFrames,
          fps: 30,
        }),
      });
      
      const data = await res.json();
      if (!res.ok) throw new Error(data.detail || 'Gagal kompilasi video');
      
      setExportedVideo(data);
      setStatusMsg(`Video MP4 siap: ${data.uid}.mp4`, 'ok');
      setCapturedFrames([]);
    } catch (err) {
      setStatusMsg(`Ekspor gagal: ${err.message}`, 'err');
      console.error('Export error:', err);
    } finally {
      setExporting(false);
    }
  }, [capturedFrames, word]);

  // LLM Settings persistence
  const handleSaveSettings = (next) => {
    setLlmSettings(next);
    localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    setStatusMsg(next.apiKey ? 'API Key LLM disimpan' : 'Pengaturan LLM disimpan (tanpa key)', 'ok');
  };

  const handleClearSettings = () => {
    setLlmSettings(EMPTY_SETTINGS);
    localStorage.removeItem(STORAGE_KEY);
    setStatusMsg('API Key LLM dihapus', 'warn');
  };

  const depthPct = (z) => Math.max(0, Math.min(100, 50 + z * 250));

  return (
    <div id="app">
      <header className="topbar">
        <div className="brand">
          <b>ISYARA</b>
          <span className="badge">AI-Powered BISINDO Sign Language Studio</span>
        </div>
        <div className="topbar-right">
          <span className={`pill ${wsConnected ? 'ok' : 'err'}`}>
            {wsConnected ? 'WS Connected' : 'WS Offline'}
          </span>
          <span className={`pill ${llmSettings.apiKey ? 'ok' : ''}`}>
            {llmSettings.apiKey ? `LLM: ${llmSettings.provider}` : 'LLM: belum diatur'}
          </span>
          <button type="button" onClick={() => setSettingsOpen(true)}>
            ⚙ API Key LLM
          </button>
        </div>
      </header>

      <div className="workspace">
        <div id="viewport">
          <HandViewer
            bundle={bundle}
            currentFrame={currentFrame}
            displayMode={displayMode}
            onTelemetry={setTelemetry}
            onStatus={setStatusMsg}
            onFrameCapture={exporting && capturingRef.current ? handleFrameCapture : null}
          />
          <div id="hud">
            <b>BISINDO</b> real-time 21-landmark rig<br />
            <span className="dim">
              huruf: <span className="val">{hud.letter}</span> · fase:{' '}
              <span className="val">{hud.phase}</span> · frame:{' '}
              <span className="val">
                {hud.frame}/{hud.totalFrames}
              </span>
            </span>
          </div>
        </div>

        <aside className="sidebar">
          <section className="card">
            <h4>Hand State &amp; Sync</h4>
            <div className="kv">
              <span>Mode Tangan</span>
              <span className={`badge-mode ${telemetry.handMode}`}>{telemetry.handMode}</span>
            </div>
            <div className="kv">
              <span>Tangan Kanan (R)</span>
              <span>{telemetry.rightActive ? 'Aktif' : 'Nonaktif'}</span>
            </div>
            <div className="kv">
              <span>Tangan Kiri (L)</span>
              <span>{telemetry.leftActive ? 'Aktif' : 'Nonaktif'}</span>
            </div>
            <div className="kv">
              <span>Rotasi Wrist R</span>
              <span>{telemetry.wristDegRight.join('°, ')}°</span>
            </div>
            <div className="kv">
              <span>Rotasi Wrist L</span>
              <span>{telemetry.wristDegLeft.join('°, ')}°</span>
            </div>
          </section>

          <section className="card">
            <h4>Depth Monitor (Sumbu Z)</h4>
            <div className="depth-row">
              <div className="kv">
                <span>Kanan Z: {telemetry.depthRight}</span>
                <span className={`dir ${telemetry.directionRight}`}>{telemetry.directionRight}</span>
              </div>
              <div className="bar-track">
                <div className="bar-fill" style={{ width: `${depthPct(telemetry.depthRight)}%` }} />
              </div>
            </div>
            <div className="depth-row">
              <div className="kv">
                <span>Kiri Z: {telemetry.depthLeft}</span>
                <span className={`dir ${telemetry.directionLeft}`}>{telemetry.directionLeft}</span>
              </div>
              <div className="bar-track">
                <div className="bar-fill" style={{ width: `${depthPct(telemetry.depthLeft)}%` }} />
              </div>
            </div>
          </section>

          <section className="card">
            <h4>Session Recorder</h4>
            <div className="kv">
              <span>Status</span>
              <span className={recording ? 'rec-on' : ''}>
                {recording ? '● Merekam' : 'Standby'}
              </span>
            </div>
            <div className="kv">
              <span>Frame Tersimpan</span>
              <span>{recordedFrames.length}</span>
            </div>
            <div className="btn-grid">
              <button
                type="button"
                className={recording ? 'danger' : ''}
                onClick={toggleRecord}
              >
                {recording ? 'Stop Rec' : 'Record'}
              </button>
              <button
                type="button"
                disabled={!recordedFrames.length}
                onClick={handleReplaySession}
              >
                Replay
              </button>
              <button
                type="button"
                disabled={!recordedFrames.length}
                onClick={handleDownloadSession}
              >
                Save JSON
              </button>
              <button
                type="button"
                disabled={!recordedFrames.length}
                onClick={() => setRecordedFrames([])}
              >
                Clear
              </button>
            </div>
          </section>

          <section className="card">
            <h4>Video Exporter (3D Mesh MP4)</h4>
            {exporting && (
              <div className="kv">
                <span>Status</span>
                <span className="rec-on">
                  {capturingRef.current ? `Capturing... ${capturedFrames.length} frames` : 'Compiling...'}
                </span>
              </div>
            )}
            <button
              type="button"
              className="primary full"
              disabled={exporting}
              onClick={handleExportVideo}
            >
              {exporting ? '⏳ Exporting...' : '🎥 Export MP4'}
            </button>
            {exportedVideo && (
              <div className="export-result">
                <a href={exportedVideo.video_url || exportedVideo.mp4_url} target="_blank" rel="noreferrer">
                  Unduh {exportedVideo.uid}.mp4
                </a>
                <span>({exportedVideo.total_frames} frame)</span>
              </div>
            )}
          </section>

          {planResult && (
            <section className="card">
              <h4>SignLLM Plan ({planResult.source})</h4>
              <div className="kv">
                <span>Teks Terkoreksi</span>
                <span>{planResult.corrected || '—'}</span>
              </div>
              <div className="tokens">
                {(planResult.tokens || []).map((t, i) => (
                  <span key={i} className="token">
                    {t.type === 'pause' ? `⏸ ${t.ms}ms` : t.text}
                  </span>
                ))}
              </div>
            </section>
          )}
        </aside>
      </div>

      <footer id="controls">
        <input
          id="word"
          type="text"
          value={word}
          onChange={(e) => setWord(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') handlePlay();
          }}
          placeholder="kata/kalimat, mis. SAYA"
        />
        <button type="button" className="primary" onClick={handlePlay} disabled={planning}>
          {planning ? 'Planning...' : paused ? 'Resume' : 'Play'}
        </button>
        <button type="button" onClick={handlePause} disabled={!streaming}>
          {paused ? 'Resume' : 'Pause'}
        </button>
        <button type="button" onClick={handleStop}>
          Stop
        </button>
        <label>
          kecepatan
          <input
            id="speed"
            type="range"
            min="0.25"
            max="3"
            step="0.25"
            value={speed}
            onChange={(e) => handleSpeedChange(e.target.value)}
          />
          <span>{speed.toFixed(2).replace(/0$/, '')}×</span>
        </label>
        <div className="mode-group">
          <span>tampilan</span>
          {[
            ['mesh', 'Mesh'],
            ['lines', 'Skeleton'],
            ['both', 'Keduanya'],
          ].map(([m, label]) => (
            <button
              key={m}
              type="button"
              className={displayMode === m ? 'active' : ''}
              onClick={() => setDisplayMode(m)}
            >
              {label}
            </button>
          ))}
        </div>
      </footer>

      <div id="status">
        <span className={status.level}>{status.text}</span>
      </div>

      <SettingsModal
        open={settingsOpen}
        settings={llmSettings}
        onSave={handleSaveSettings}
        onClear={handleClearSettings}
        onClose={() => setSettingsOpen(false)}
      />
    </div>
  );
}
