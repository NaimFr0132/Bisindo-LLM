import React, { useState, useRef, useEffect, useCallback } from 'react';
import SettingsModal, { EMPTY_SETTINGS, loadLlmSettings, STORAGE_KEY } from './components/SettingsModal.jsx';
import AboutModal from './components/AboutModal.jsx';
import GradientASCII from './components/reactbits/GradientASCII.jsx';
import LiquidChrome from './components/reactbits/LiquidChrome.jsx';
import ShinyText from './components/reactbits/ShinyText.jsx';
import SpotlightCard from './components/reactbits/SpotlightCard.jsx';
import TechText from './components/reactbits/TechText.jsx';
import ThoughtLine from './components/reactbits/ThoughtLine.jsx';
import './chat.css';

const EXAMPLES = [
  { label: 'Buat video', text: 'Buatkan video hallo selamat datang' },
  { label: 'Bahasa isyarat', text: 'Apa itu BISINDO?' },
  { label: 'Teman inklusi', text: 'Bagaimana cara berkomunikasi dengan teman Tuli?' },
];

const MAX_MESSAGE_WORDS = 50; // samakan dengan MAX_MESSAGE_WORDS di backend/services/plan.py

// ShinyText menggambar di canvas, jadi butuh warna jadi, bukan var(--ink).
const TITLE_COLORS = { light: ['#141413', '#256ABF'], dark: ['#F0EEE6', '#74ABE2'] };

const isPhone = () => window.matchMedia('(max-width: 700px)').matches; // sama dengan batas di chat.css
const SWIPE_PX = 60;

const THEME_KEY = 'isyara_theme';

function initialTheme() {
  const saved = localStorage.getItem(THEME_KEY);
  if (saved === 'dark' || saved === 'light') return saved;
  return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

const CLIENT_KEY = 'isyara_client';

/** ID acak per browser (bukan akun), supaya riwayat chat tidak tercampur antarpengguna. */
function clientId() {
  let id = localStorage.getItem(CLIENT_KEY);
  if (!/^[0-9a-f]{32}$/.test(id || '')) {
    // getRandomValues, bukan randomUUID: randomUUID tidak ada di HTTP biasa (mis. akses lewat IP LAN).
    id = Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('');
    localStorage.setItem(CLIENT_KEY, id);
  }
  return id;
}

async function getJson(url, options = {}) {
  const res = await fetch(url, {
    ...options,
    headers: { ...options.headers, 'X-Isyara-Client': clientId() },
  });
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

/** Ikon tema tujuan: bulan saat terang, matahari saat gelap. */
function ThemeIcon({ theme }) {
  return (
    <svg
      key={theme}
      className="theme-icon"
      viewBox="0 0 24 24"
      width="18"
      height="18"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {theme === 'dark' ? (
        <>
          <circle cx="12" cy="12" r="4" />
          <path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M4.93 19.07l1.41-1.41M17.66 6.34l1.41-1.41" />
        </>
      ) : (
        <path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8Z" />
      )}
    </svg>
  );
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
  const [editing, setEditing] = useState(null);
  const [isProcessing, setIsProcessing] = useState(false);
  const [llmSettings, setLlmSettings] = useState(() => loadLlmSettings());
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [aboutOpen, setAboutOpen] = useState(false);
  const [sidebarOpen, setSidebarOpen] = useState(() => !isPhone());
  const swipeStart = useRef(null);
  const [theme, setTheme] = useState(initialTheme);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    localStorage.setItem(THEME_KEY, theme);
  }, [theme]);

  // Gelap melebar dari tombol; saat kembali ke terang, gelap menyusut lagi ke tombol.
  const toggleTheme = (e) => {
    const next = theme === 'dark' ? 'light' : 'dark';
    const root = document.documentElement;
    const apply = () => {
      root.dataset.theme = next; // langsung, supaya snapshot "sesudah" sudah bertema baru
      setTheme(next);
    };
    if (!document.startViewTransition || window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      apply();
      return;
    }
    const b = e.currentTarget.getBoundingClientRect();
    const x = b.left + b.width / 2;
    const y = b.top + b.height / 2;
    const r = Math.hypot(Math.max(x, window.innerWidth - x), Math.max(y, window.innerHeight - y));
    const grow = [`circle(0px at ${x}px ${y}px)`, `circle(${r}px at ${x}px ${y}px)`];
    const toDark = next === 'dark';
    root.dataset.themeTo = next;
    const t = document.startViewTransition(apply);
    t.ready.then(() => {
      root.animate(
        { clipPath: toDark ? grow : [...grow].reverse() },
        {
          duration: 500,
          easing: 'cubic-bezier(0.4, 0, 0.2, 1)',
          pseudoElement: toDark ? '::view-transition-new(root)' : '::view-transition-old(root)',
        },
      );
    });
    t.finished.finally(() => {
      if (root.dataset.themeTo === next) delete root.dataset.themeTo; // jangan hapus milik klik berikutnya
    });
  };

  const messagesEndRef = useRef(null);
  const editedRow = useRef(null);

  const refreshConversations = useCallback(() => {
    getJson('/api/conversations')
      .then((data) => setConversations(data.conversations))
      .catch(() => {}); // daftar riwayat opsional; chat tetap jalan
  }, []);

  useEffect(refreshConversations, [refreshConversations]);

  useEffect(() => {
    if (editing) return;
    if (editedRow.current) {
      editedRow.current.scrollIntoView({ block: 'nearest' });
      editedRow.current = null;
      return;
    }
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, isProcessing]);

  useEffect(() => {
    const onKey = (e) => {
      if (e.key !== 'Escape') return;
      setSettingsOpen(false);
      setAboutOpen(false);
      if (isPhone()) setSidebarOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // Usap ke kanan membuka riwayat, ke kiri menutup. Gerakan vertikal (gulir) diabaikan.
  const handleTouchStart = (e) => {
    const skip = e.touches.length > 1 || e.target.closest('textarea, video, .modal-backdrop, .tech-text');
    swipeStart.current = skip ? null : { x: e.touches[0].clientX, y: e.touches[0].clientY };
  };

  const handleTouchEnd = (e) => {
    const start = swipeStart.current;
    swipeStart.current = null;
    if (!start) return;
    const dx = e.changedTouches[0].clientX - start.x;
    const dy = e.changedTouches[0].clientY - start.y;
    if (Math.abs(dx) > SWIPE_PX && Math.abs(dx) > 2 * Math.abs(dy)) setSidebarOpen(dx > 0);
  };

  const startNewConversation = () => {
    if (isProcessing) return;
    if (isPhone()) setSidebarOpen(false);
    setEditing(null);
    setMessages([]);
    setConversationId(null);
  };

  const openConversation = async (id) => {
    if (isProcessing) return;
    if (isPhone()) setSidebarOpen(false);
    try {
      const conv = await getJson(`/api/conversations/${id}`);
      setEditing(null);
      setMessages(conv.messages);
      setConversationId(conv.id);
    } catch (err) {
      setMessages((prev) => [...prev, localMessage('notice', err.message)]);
    }
  };

  const wordCount = input.split(/\s+/).filter(Boolean).length;
  const tooLong = wordCount > MAX_MESSAGE_WORDS;

  const deleteConversation = async (conv) => {
    if (isProcessing || !window.confirm(`Hapus percakapan "${conv.title}"? Tindakan ini tidak bisa dibatalkan.`)) return;
    try {
      await getJson(`/api/conversations/${conv.id}`, { method: 'DELETE' });
      if (conv.id === conversationId) {
        setEditing(null);
        setMessages([]);
        setConversationId(null);
      }
    } catch (err) {
      setMessages((prev) => [...prev, localMessage('notice', err.message)]);
    }
    refreshConversations();
  };

  const handleSend = async () => {
    const text = (editing ? editing.text : input).trim();
    if (!text || text.split(/\s+/).length > MAX_MESSAGE_WORDS || isProcessing) return;
    if (!llmSettings.apiKey) {
      setSettingsOpen(true); // pesan tetap di kolom ketik
      return;
    }

    const pending = localMessage('user', text);
    if (!editing) {
      setInput('');
      setMessages((prev) => [...prev, pending]);
    }

    setIsProcessing(true);
    try {
      const data = await getJson('/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message: text,
          edit_message_id: editing?.id,
          reply_id: editing?.replyId,
          conversation_id: conversationId,
          api_key: llmSettings.apiKey,
          provider: llmSettings.provider || 'auto',
          base_url: llmSettings.baseUrl || '',
          model: llmSettings.model || '',
        }),
      });
      if (data.error) throw new Error(data.error);
      if (editing) {
        editedRow.current = document.getElementById('message-' + editing.id);
        setMessages((prev) => prev.map((m) => {
          if (m.id === editing.id) return data.messages[0];
          if (m.id === editing.replyId) return data.messages[1];
          return m;
        }));
        setEditing(null);
      } else {
        setMessages((prev) => [...prev.filter((m) => m.id !== pending.id), ...data.messages]);
      }
      setConversationId(data.conversation_id);
      refreshConversations();
    } catch (err) {
      if (editing) setEditing({ ...editing, error: err.message });
      else setMessages((prev) => [...prev, localMessage('notice', err.message)]);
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
    <div
      className={`app-chat ${sidebarOpen ? '' : 'app-chat--closed'}`}
      onTouchStart={handleTouchStart}
      onTouchEnd={handleTouchEnd}
    >
      {sidebarOpen && <div className="sidebar-backdrop" onClick={() => setSidebarOpen(false)} />}
      <aside id="riwayat" className="chat-sidebar" aria-label="Riwayat percakapan" inert={!sidebarOpen}>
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
              <div key={conv.id} className="sidebar-row">
                <button
                  type="button"
                  className={`sidebar-item ${conversationId === conv.id ? 'active' : ''}`}
                  onClick={() => openConversation(conv.id)}
                >
                  {conv.title}
                </button>
                <button
                  type="button"
                  className="sidebar-delete"
                  onClick={() => deleteConversation(conv)}
                  disabled={isProcessing}
                  aria-label={`Hapus percakapan ${conv.title}`}
                  title="Hapus percakapan"
                >
                  <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v5M14 11v5" />
                  </svg>
                </button>
              </div>
            ))
          )}
        </div>
      </aside>

      <header className="chat-header">
        <div className="chat-brand">
          <button
            type="button"
            className="settings-btn icon-btn"
            onClick={() => setSidebarOpen((open) => !open)}
            aria-expanded={sidebarOpen}
            aria-controls="riwayat"
            aria-label={sidebarOpen ? 'Tutup riwayat' : 'Buka riwayat'}
            title={sidebarOpen ? 'Tutup riwayat' : 'Buka riwayat'}
          >
            <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <rect x="3" y="4" width="18" height="16" rx="2" />
              <path d={sidebarOpen ? 'M9 4v16M16 9l-3 3 3 3' : 'M9 4v16M13 9l3 3-3 3'} />
            </svg>
          </button>
          <TechText
            className="brand-text"
            text="ISYARA"
            fontWeight={400}
            fontSize={28}
            letterSpacing={0.04}
            accentColor={theme === 'light' ? '#256ABF' : '#4A90D9'}
            align="left"
            dashLength={2}
            dashGap={1}
            strokeWidth={1}
            specks={8}
            labels={false}
          />
          <span className="chat-subtitle">Studio Bahasa Isyarat BISINDO</span>
        </div>
        <div className="chat-actions">
          <button type="button" className="settings-btn" onClick={() => setAboutOpen(true)}>
            Tentang
          </button>
          <button
            type="button"
            className="settings-btn icon-btn"
            onClick={toggleTheme}
            aria-label={theme === 'dark' ? 'Mode terang' : 'Mode gelap'}
            title={theme === 'dark' ? 'Mode terang' : 'Mode gelap'}
          >
            <ThemeIcon theme={theme} />
          </button>
          <button
            type="button"
            className="settings-btn"
            onClick={() => setSettingsOpen(true)}
          >
            Pengaturan
          </button>
        </div>
      </header>

      <div className={`chat-background chat-background--${theme} ${messages.length ? 'chat-background--quiet' : ''}`} aria-hidden="true">
        {theme === 'light' ? (
          <LiquidChrome lightMode maxDevicePixelRatio={1} />
        ) : (
          <GradientASCII shape="rise" scale={0.75} flow={0} speed={0} cellSize={14} dpr={1} />
        )}
      </div>

      <div className="chat-messages">
        {messages.length === 0 && (
          <div className="chat-welcome">
            <h1>
              <ShinyText
                text="Ketik kata, lihat ejaan isyaratnya."
                color={TITLE_COLORS[theme][0]}
                shineColor={TITLE_COLORS[theme][1]}
                trigger="view"
              />
            </h1>
            <p>
              ISYARA membuat video fingerspelling BISINDO (maksimal 10 kata per video) dan menjawab
              pertanyaan seputar bahasa isyarat dan teman-teman inklusi. Isi API key
              lewat Pengaturan sebelum mulai.
            </p>
            <ul className="chat-examples">
              {EXAMPLES.map((example) => (
                <li key={example.text}>
                  <SpotlightCard
                    className="example-card"
                    theme={theme}
                    spotlightColor="#74ABE2"
                    intensity={0.4}
                  >
                    <button type="button" onClick={() => setInput(example.text)}>
                      <span className="example-label">{example.label}</span>
                      {example.text}
                    </button>
                  </SpotlightCard>
                </li>
              ))}
            </ul>
          </div>
        )}

        {messages.map((msg, index) => (
          <article key={msg.id} id={'message-' + msg.id} className={roleClass(msg.role)}>
            <div className="message-role">{roleLabel(msg.role)}</div>
            <div className="message-content">
              {msg.log?.finished_at && (
                <ThoughtLine
                  working={false}
                  elapsed={(new Date(msg.log.finished_at) - new Date(msg.log.started_at)) / 1000}
                  doneLabel="Berpikir selama"
                  fontSize={13}
                  collapsible={false}
                />
              )}
              {editing?.id === msg.id ? (
                <form className="message-edit" onSubmit={(e) => { e.preventDefault(); handleSend(); }}>
                  <textarea autoFocus aria-label="Edit pesan" rows={4} maxLength={2000}
                    value={editing.text} disabled={isProcessing}
                    onKeyDown={(e) => { if (!isProcessing && e.key === 'Escape') setEditing(null); }}
                    onChange={(e) => setEditing({ ...editing, text: e.target.value, error: '' })} />
                  {editing.error && <div role="alert">{editing.error}</div>}
                  <div>
                    <small>{editing.text.split(/\s+/).filter(Boolean).length}/{MAX_MESSAGE_WORDS} kata</small>
                    <button type="button" disabled={isProcessing} onClick={() => setEditing(null)}>Batal</button>
                    <button type="submit" disabled={isProcessing || !editing.text.trim()
                      || editing.text.trim() === msg.content || editing.text.trim().split(/\s+/).length > MAX_MESSAGE_WORDS}>
                      {isProcessing ? 'Memproses…' : messages[index + 1]?.video ? 'Simpan & buat ulang video' : 'Simpan & kirim ulang'}
                    </button>
                  </div>
                </form>
              ) : <div className="message-text">{msg.content}</div>}
              {msg.video && <VideoCard video={msg.video} />}
              <time className="message-time" dateTime={msg.created_at}>
                {new Date(msg.created_at).toLocaleTimeString('id-ID', {
                  hour: '2-digit',
                  minute: '2-digit',
                })}
                {msg.edited_at && ' · Diedit'}
                {msg.role === 'user' && !msg.id.startsWith('local-') && !editing
                  && ['assistant', 'notice'].includes(messages[index + 1]?.role)
                  && !messages[index + 1].id.startsWith('local-') && (
                  <button type="button" className="edit-trigger" disabled={isProcessing}
                    onClick={() => setEditing({ id: msg.id, text: msg.content, replyId: messages[index + 1].id })}>
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                      <path d="M4 16 16 4a3 3 0 0 1 4 4L8 20l-5 1zM14 6l4 4" />
                    </svg> Edit
                  </button>
                )}
              </time>
            </div>
          </article>
        ))}

        {isProcessing && !editing && (
          <article className="message message--assistant">
            <div className="message-role">ISYARA</div>
            <div className="message-content">
              {/* color wajib diisi: dengan currentColor, kilau teksnya menjadi transparan. */}
              <ThoughtLine
                label="Sedang berpikir…"
                doneLabel="Berpikir selama"
                color="var(--ink)"
                glyphColor="var(--action)"
                fontSize={15}
                collapsible={false}
              />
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
              placeholder="Tulis pesan"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={handleKeyDown}
              rows={1}
              maxLength={2000}
              disabled={isProcessing || !!editing}
              aria-label="Tulis pesan"
              aria-describedby="word-count"
              aria-invalid={tooLong}
            />
            <span id="word-count" className={`word-count ${tooLong ? 'word-count--over' : ''}`}>
              {wordCount}/{MAX_MESSAGE_WORDS} kata
            </span>
            <button
              type="button"
              className="chat-send"
              onClick={handleSend}
              disabled={isProcessing || !!editing || !input.trim() || tooLong}
            >
              {isProcessing ? 'Memproses' : 'Kirim'}
            </button>
          </div>
        </div>
      </div>

      <SettingsModal
        open={settingsOpen}
        settings={llmSettings}
        onSave={saveSettings}
        onClear={clearSettings}
        onClose={() => setSettingsOpen(false)}
      />
      <AboutModal open={aboutOpen} onClose={() => setAboutOpen(false)} />
    </div>
  );
}
