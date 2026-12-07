import React, { useState, useRef, useEffect } from 'react';

/**
 * ChatInterface - Main chat UI with Gemini LLM integration
 */
export default function ChatInterface({
  onVideoGenerated,
  onOpenSettings,
  hasApiKey,
}) {
  const [messages, setMessages] = useState([
    {
      id: 1,
      role: 'assistant',
      content: 'Halo! Saya dapat membantu Anda membuat video BISINDO. Ketik kata atau kalimat yang ingin Anda visualisasikan dalam bahasa isyarat.',
      timestamp: new Date(),
    }
  ]);
  const [input, setInput] = useState('');
  const [isProcessing, setIsProcessing] = useState(false);
  const messagesEndRef = useRef(null);
  const inputRef = useRef(null);

  const scrollToBottom = () => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  };

  useEffect(() => {
    scrollToBottom();
  }, [messages]);

  const addMessage = (role, content, videoData = null) => {
    const newMsg = {
      id: Date.now(),
      role,
      content,
      videoData,
      timestamp: new Date(),
    };
    setMessages(prev => [...prev, newMsg]);
    return newMsg;
  };

  const handleSend = async () => {
    if (!input.trim() || isProcessing) return;

    // Check API Key
    if (!hasApiKey) {
      addMessage('assistant', '⚠️ Mohon masukkan API Key terlebih dahulu di pengaturan (klik ikon ⚙ di pojok kanan atas).');
      onOpenSettings();
      return;
    }

    const userMessage = input.trim();
    setInput('');
    addMessage('user', userMessage);
    setIsProcessing(true);

    try {
      // Call Gemini LLM to process request
      const response = await fetch('/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ message: userMessage }),
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.detail || 'Gagal memproses permintaan');
      }

      // If LLM detected video generation request
      if (data.action === 'generate_video' && data.word) {
        addMessage('assistant', `Baik, saya akan membuat video untuk kata "${data.word}". Mohon tunggu sebentar...`);

        // Generate video
        const videoResponse = await fetch('/api/compile-video-from-text', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            word: data.word,
            stream_and_capture: true,
          }),
        });

        const videoData = await videoResponse.json();

        if (!videoResponse.ok) {
          throw new Error(videoData.detail || 'Gagal membuat video');
        }

        // Add video message
        const videoMsg = addMessage(
          'assistant',
          `Video untuk "${data.word}" berhasil dibuat! Klik video untuk melihat detail dan mengekspor.`,
          videoData
        );

        if (onVideoGenerated) {
          onVideoGenerated(videoData, videoMsg);
        }
      } else {
        // Regular chat response
        addMessage('assistant', data.response || 'Maaf, saya tidak mengerti permintaan Anda.');
      }
    } catch (error) {
      addMessage('assistant', `❌ Error: ${error.message}`);
      console.error('Chat error:', error);
    } finally {
      setIsProcessing(false);
    }
  };

  const handleKeyPress = (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSend();
    }
  };

  return (
    <div className="chat-container">
      <div className="chat-messages">
        {messages.map((msg) => (
          <div key={msg.id} className={`message ${msg.role}`}>
            <div className="message-avatar">
              {msg.role === 'assistant' ? '🤖' : '👤'}
            </div>
            <div className="message-content">
              <div className="message-text">{msg.content}</div>
              {msg.videoData && (
                <div className="message-video-preview">
                  <video
                    src={msg.videoData.video_url}
                    controls
                    className="video-thumbnail"
                    onClick={() => onVideoGenerated && onVideoGenerated(msg.videoData, msg)}
                  />
                  <div className="video-info">
                    <span className="video-word">{msg.videoData.word}</span>
                    <span className="video-frames">{msg.videoData.total_frames} frames</span>
                  </div>
                </div>
              )}
              <div className="message-time">
                {msg.timestamp.toLocaleTimeString('id-ID', { 
                  hour: '2-digit', 
                  minute: '2-digit' 
                })}
              </div>
            </div>
          </div>
        ))}
        {isProcessing && (
          <div className="message assistant">
            <div className="message-avatar">🤖</div>
            <div className="message-content">
              <div className="message-text typing-indicator">
                <span></span><span></span><span></span>
              </div>
            </div>
          </div>
        )}
        <div ref={messagesEndRef} />
      </div>

      <div className="chat-input-container">
        <textarea
          ref={inputRef}
          className="chat-input"
          placeholder="Ketik pesan... (mis: 'Buatkan video untuk kata HALO')"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyPress={handleKeyPress}
          rows={1}
          disabled={isProcessing}
        />
        <button
          className="chat-send-btn"
          onClick={handleSend}
          disabled={isProcessing || !input.trim()}
        >
          {isProcessing ? '⏳' : '📤'}
        </button>
      </div>
    </div>
  );
}
