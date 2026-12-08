import React, { useState, useRef, useEffect, useCallback } from 'react';
import SettingsModal, { loadLlmSettings, STORAGE_KEY } from './components/SettingsModal.jsx';
import './chat.css';

const EXAMPLES = [
  'Buatkan video hallo selamat datang',
  'Apa itu BISINDO?',
  'Buatkan video SAYA',
];

const THEME_KEY = 'isyara_theme';

function initialTheme() {
  const saved = localStorage.getItem(THEME_KEY);
  if (saved === 'dark' || saved === 'light') return saved;
  return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

const EMPTY_SETTINGS = { provider: 'gemini', apiKey: '', baseUrl: '', model: '' };

async function getJson(url, options) {
  const res = await fetch(url, options);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const detail = Array.isArray(data.detail) ? data.detail.map((d) => d.msg).join('; ') : data.detail;
    throw new Error(detail || `Permintaan gagal (HTTP ${res.status})`);
  }
  return data;
}

/** Pesan lokal yang tidak disimpan di backend (mis. error jaringan). */
function localMessage(role, content) {
  return { id: `local-${Date.now()}-${Math.random()}`, role, content, created_at: new Date().toISOString() };
}

function VideoCard({ video }) {
  return (
    <div className="message-video">
      <video src={video.url} controls preload="metadata" playsInline aria-label={`Video isyara ${video.word}`} />
      <div className="video-bar">
        <span className="video-meta">
          <span className="video-word">{video.word}</span>
          <span className="video-facts">
            {video.seconds} detik · {video.frames} frame · 30 fps
          </span>
        </span>
        <a className="video-download" href={video.url} download={video.file}>
          Unduh MP4
        </a>
      </div>
    </div>
  );
}

export default function AppChat() {
  const [messages, setMessages] = useState([]);
  const [conversations, setConversations] = useState([]);
  const [conversationId, setConversationId] = useState(null);
  const [input, setInput] = useState('');
  const [isProcessing, setIsProcessing] = useState(false);
  const [llmSettings, setLlmSettings] = useState(() => loadLlmSettings());
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [theme, setTheme] = useState(initialTheme);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    localStorage.setItem(THEME_KEY, theme);
  }, [theme]);

  const messagesEndRef = useRef(null);

  const refreshConversations = useCallback(() => {
    getJson('/api/conversations')
      .then((data) => setConversations(data.conversations))
      .catch(() => {}); // daftar riwayat opsional; chat tetap jalan
  }, []);

  useEffect(refreshConversations, [refreshConversations]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, isProcessing]);

  useEffect(() => {
    const onKey = (e) => {
      if (e.key === 'Escape' && settingsOpen) setSettingsOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [settingsOpen]);

  const startNewConversation = () => {
    if (isProcessing) return;
    setMessages([]);
    setConversationId(null);
  };

  const openConversation = async (id) => {
    if (isProcessing) return;
    try {
      const conv = await getJson(`/api/conversations/${id}`);
      setMessages(conv.messages);
      setConversationId(conv.id);
    } catch (err) {
      setMessages((prev) => [...prev, localMessage('notice', err.message)]);
    }
  };

  const handleSend = async () => {
    const text = input.trim();
    if (!text || isProcessing) return;

    setInput('');
    const pending = localMessage('user', text);
    setMessages((prev) => [...prev, pending]);

    if (!llmSettings.apiKey) {
      setMessages((prev) => [...prev, localMessage('notice', 'Mohon masukkan API key terlebih dahulu di Pengaturan.')]);
      setSettingsOpen(true);
      return;
    }

    setIsProcessing(true);
    try {
      const data = await getJson('/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message: text,
          conversation_id: conversationId,
          api_key: llmSettings.apiKey,
          provider: llmSettings.provider || 'auto',
          base_url: llmSettings.baseUrl || '',
          model: llmSettings.model || '',
        }),
      });
      // Ganti pesan sementara dengan versi yang tersimpan di backend.
      setMessages((prev) => [...prev.filter((m) => m.id !== pending.id), ...data.messages]);
      setConversationId(data.conversation_id);
      refreshConversations();
    } catch (err) {
      setMessages((prev) => [...prev, localMessage('notice', err.message)]);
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
          <button type="button" className="sidebar-new" onClick={startNewConversation} disabled={isProcessing}>
            Percakapan baru
          </button>
        </div>
        <div className="sidebar-list">
          {conversations.length === 0 ? (
            <p className="sidebar-empty">Belum ada percakapan</p>
          ) : (
            conversations.map((conv) => (
              <button
                key={conv.id}
                type="button"
                className={`sidebar-item ${conversationId === conv.id ? 'active' : ''}`}
                onClick={() => openConversation(conv.id)}
              >
                {conv.title}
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
        <div className="chat-actions">
          <button
            type="button"
            className="settings-btn"
            onClick={() => setTheme((t) => (t === 'dark' ? 'light' : 'dark'))}
            aria-pressed={theme === 'dark'}
          >
            {theme === 'dark' ? 'Mode terang' : 'Mode gelap'}
          </button>
          <button
            type="button"
            className="settings-btn"
            onClick={() => setSettingsOpen(true)}
            aria-label="Buka pengaturan API"
          >
            Pengaturan
          </button>
        </div>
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
          </div>
        )}

        {messages.map((msg) => (
          <article key={msg.id} className={roleClass(msg.role)}>
            <div className="message-role">{roleLabel(msg.role)}</div>
            <div className="message-content">
              <div className="message-text">{msg.content}</div>
              {msg.video && <VideoCard video={msg.video} />}
              <time className="message-time" dateTime={msg.created_at}>
                {new Date(msg.created_at).toLocaleTimeString('id-ID', {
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
              placeholder="Tulis pesan, misalnya: buatkan video hallo selamat datang"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={handleKeyDown}
              rows={1}
              maxLength={2000}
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
    </div>
  );
}
