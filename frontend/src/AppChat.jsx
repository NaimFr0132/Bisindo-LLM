import React, { useState, useRef, useEffect, useCallback } from 'react';
import SettingsModal, { loadLlmSettings, STORAGE_KEY } from './components/SettingsModal.jsx';
import VideoViewerModal from './components/VideoViewerModal.jsx';
import './chat.css';

const EXAMPLES = [
  'Buatkan video untuk kata HALO',
  'Apa itu BISINDO?',
  'Buatkan video SAYA',
];

const EMPTY_SETTINGS = { provider: 'gemini', apiKey: '', baseUrl: '', model: '' };

export default function AppChat() {
  const [messages, setMessages] = useState([]);
  const [sessions, setSessions] = useState([]);
  const [currentSessionId, setCurrentSessionId] = useState(null);
  const [input, setInput] = useState('');
  const [isProcessing, setIsProcessing] = useState(false);
  const [llmSettings, setLlmSettings] = useState(() => loadLlmSettings());
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [viewerOpen, setViewerOpen] = useState(false);
  const [currentVideo, setCurrentVideo] = useState(null);
  const [bundle, setBundle] = useState(null);
  const [bundleError, setBundleError] = useState(null);

  const messagesEndRef = useRef(null);

  useEffect(() => {
    let alive = true;
    fetch('/bisindo_keypoints_all.json')
      .then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.json();
      })
      .then((data) => {
        if (alive) setBundle(data);
      })
      .catch((err) => {
        if (alive) setBundleError(err.message);
      });
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, isProcessing]);

  useEffect(() => {
    const onKey = (e) => {
      if (e.key !== 'Escape') return;
      if (viewerOpen) setViewerOpen(false);
      else if (settingsOpen) setSettingsOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [viewerOpen, settingsOpen]);

  const addMessage = useCallback((role, content, videoData = null) => {
    setMessages((prev) => [
      ...prev,
      { id: `${Date.now()}-${prev.length}`, role, content, videoData, timestamp: new Date() },
    ]);
  }, []);

  const startNewSession = useCallback(() => {
    if (messages.length > 0) {
      const sessionId = `session-${Date.now()}`;
      const firstUserMsg = messages.find((m) => m.role === 'user');
      const title = firstUserMsg?.content.slice(0, 40) || 'Percakapan baru';
      setSessions((prev) => [{ id: sessionId, title, messages: [...messages] }, ...prev]);
    }
    setMessages([]);
    setCurrentSessionId(null);
  }, [messages]);

  const loadSession = useCallback((session) => {
    setMessages(session.messages);
    setCurrentSessionId(session.id);
  }, []);

  const handleSend = async () => {
    const text = input.trim();
    if (!text || isProcessing) return;

    setInput('');

    if (!llmSettings.apiKey) {
      addMessage('user', text);
      addMessage('notice', 'Mohon masukkan API terlebih dahulu di pengaturan.');
      setSettingsOpen(true);
      return;
    }

    addMessage('user', text);
    setIsProcessing(true);

    try {
      const chatRes = await fetch('/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message: text,
          api_key: llmSettings.apiKey,
          provider: llmSettings.provider || 'openai',
          base_url: llmSettings.baseUrl || '',
          model: llmSettings.model || '',
        }),
      });

      const chatData = await chatRes.json();
      if (!chatRes.ok) throw new Error(chatData.detail || 'Permintaan gagal diproses');

      if (chatData.action !== 'generate_video' || !chatData.word) {
        addMessage('assistant', chatData.response || 'Maaf, saya belum bisa menjawab itu.');
        return;
      }

      addMessage('assistant', chatData.response || `Menyiapkan video untuk "${chatData.word}".`);

      const videoRes = await fetch('/api/compile-video-auto', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: chatData.word }),
      });

      const videoData = await videoRes.json();
      if (!videoRes.ok) throw new Error(videoData.detail || 'Video gagal dibuat');

      addMessage(
        'assistant',
        `Video untuk "${videoData.word}" sudah siap. Buka untuk memutar dan mengunduh.`,
        videoData,
      );
    } catch (err) {
      addMessage('notice', err.message);
    } finally {
      setIsProcessing(false);
    }
  };

  const handleKeyDown = (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSend();
    }
  };

  const openViewer = (videoData) => {
    setCurrentVideo(videoData);
    setViewerOpen(true);
  };

  const downloadVideo = (videoData) => {
    if (!videoData?.video_url) return;
    const a = document.createElement('a');
    a.href = videoData.video_url;
    a.download = `${videoData.uid}.mp4`;
    a.click();
  };

  const saveSettings = (next) => {
    setLlmSettings(next);
    localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  };

  const clearSettings = () => {
    setLlmSettings(EMPTY_SETTINGS);
    localStorage.removeItem(STORAGE_KEY);
  };

  const roleLabel = (role) => {
    if (role === 'user') return 'Anda';
    if (role === 'notice') return 'Sistem';
    return 'ISYARA';
  };

  const roleClass = (role) => {
    if (role === 'user') return 'message message--user';
    if (role === 'notice') return 'message message--notice';
    return 'message message--assistant';
  };

  return (
    <div className="app-chat">
      <aside className="chat-sidebar">
        <div className="sidebar-head">
          <h2>Riwayat</h2>
        </div>
        <div className="sidebar-list">
          {sessions.length === 0 ? (
            <p className="sidebar-empty">Belum ada percakapan</p>
          ) : (
            sessions.map((session) => (
              <button
                key={session.id}
                type="button"
                className={`sidebar-item ${currentSessionId === session.id ? 'active' : ''}`}
                onClick={() => loadSession(session)}
              >
                {session.title}
              </button>
            ))
          )}
        </div>
      </aside>

      <header className="chat-header">
        <div className="chat-brand">
          <b>ISYARA</b>
          <span className="chat-subtitle">Studio Bahasa Isyarat BISINDO</span>
        </div>
        <button
          type="button"
          className="settings-btn"
          onClick={() => setSettingsOpen(true)}
          aria-label="Buka pengaturan API"
        >
          Pengaturan
        </button>
      </header>

      <div className="chat-messages">
        {messages.length === 0 && (
          <div className="chat-welcome">
            <h1>Mulai percakapan, lalu minta videonya.</h1>
            <p>
              ISYARA menjawab pertanyaan biasa dan membuat video bahasa isyarat saat Anda
              memintanya. Isi API key dulu lewat Pengaturan agar asisten bisa membalas.
            </p>
            <ul className="chat-examples">
              {EXAMPLES.map((example) => (
                <li key={example}>
                  <button type="button" onClick={() => setInput(example)}>
                    {example}
                  </button>
                </li>
              ))}
            </ul>
            {bundleError && (
              <p>Data huruf gagal dimuat ({bundleError}). Video belum bisa diputar.</p>
            )}
          </div>
        )}

        {messages.map((msg) => (
          <article key={msg.id} className={roleClass(msg.role)}>
            <div className="message-role">{roleLabel(msg.role)}</div>
            <div className="message-content">
              <div className="message-text">{msg.content}</div>

              {msg.videoData && (
                <button
                  type="button"
                  className="message-video"
                  onClick={() => openViewer(msg.videoData)}
                >
                  <span className="video-meta">
                    <span className="video-word">{msg.videoData.word}</span>
                    <span className="video-facts">
                      {msg.videoData.total_frames} frame, 30 fps
                    </span>
                  </span>
                  <span className="video-open">Buka video</span>
                </button>
              )}

              <time className="message-time" dateTime={msg.timestamp.toISOString()}>
                {msg.timestamp.toLocaleTimeString('id-ID', {
                  hour: '2-digit',
                  minute: '2-digit',
                })}
              </time>
            </div>
          </article>
        ))}

        {isProcessing && (
          <article className="message message--assistant">
            <div className="message-role">ISYARA</div>
            <div className="message-content">
              <div className="typing" role="status" aria-label="ISYARA sedang menyiapkan balasan">
                <span />
                <span />
                <span />
              </div>
            </div>
          </article>
        )}

        <div ref={messagesEndRef} />
      </div>

      <div className="chat-composer">
        <div className="chat-composer-container">
          <div className="chat-composer-inner">
            <textarea
              id="chat-input"
              className="chat-input"
              placeholder="Tulis pesan, misalnya: buatkan video untuk kata HALO"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={handleKeyDown}
              rows={1}
              disabled={isProcessing}
              aria-label="Tulis pesan"
            />
            <button
              type="button"
              className="chat-send"
              onClick={handleSend}
              disabled={isProcessing || !input.trim()}
            >
              {isProcessing ? 'Memproses' : 'Kirim'}
            </button>
          </div>
          {!llmSettings.apiKey && (
            <p className="chat-composer-note">
              Belum ada API key. Buka Pengaturan untuk menambahkannya.
            </p>
          )}
        </div>
      </div>

      <SettingsModal
        open={settingsOpen}
        settings={llmSettings}
        onSave={saveSettings}
        onClear={clearSettings}
        onClose={() => setSettingsOpen(false)}
      />

      {viewerOpen && currentVideo && bundle && (
        <VideoViewerModal
          videoData={currentVideo}
          bundle={bundle}
          onClose={() => setViewerOpen(false)}
          onExport={downloadVideo}
        />
      )}
    </div>
  );
}
