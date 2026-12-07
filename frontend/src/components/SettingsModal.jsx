import React, { useState } from 'react';

export const STORAGE_KEY = 'bisindo_llm_settings';

export function loadLlmSettings() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { provider: 'openai', apiKey: '', baseUrl: '', model: '' };
    return {
      provider: 'openai',
      apiKey: '',
      baseUrl: '',
      model: '',
      ...JSON.parse(raw),
    };
  } catch {
    return { provider: 'openai', apiKey: '', baseUrl: '', model: '' };
  }
}

const DEFAULT_BASE_URLS = {
  openai: 'https://api.openai.com/v1',
  groq: 'https://api.groq.com/openai/v1',
  deepseek: 'https://api.deepseek.com',
  gemini: 'https://generativelanguage.googleapis.com/v1beta/openai',
  anthropic: 'https://api.anthropic.com',
  openrouter: 'https://openrouter.ai/api/v1',
};

export default function SettingsModal({ open, settings, onSave, onClear, onClose }) {
  const [provider, setProvider] = useState(settings.provider || 'openai');
  const [apiKey, setApiKey] = useState(settings.apiKey || '');
  const [baseUrl, setBaseUrl] = useState(settings.baseUrl || DEFAULT_BASE_URLS.openai);
  const [model, setModel] = useState(settings.model || '');
  const [validating, setValidating] = useState(false);
  const [validationResult, setValidationResult] = useState(null);

  if (!open) return null;

  const handleProviderChange = (newProvider) => {
    setProvider(newProvider);
    setBaseUrl(DEFAULT_BASE_URLS[newProvider] || '');
  };

  const handleSubmit = (e) => {
    e.preventDefault();
    onSave({
      provider,
      apiKey: apiKey.trim(),
      baseUrl: baseUrl.trim(),
      model: model.trim(),
    });
    onClose();
  };

  const handleDelete = () => {
    setApiKey('');
    setBaseUrl('');
    setModel('');
    onClear();
  };

  const handleValidate = async () => {
    if (!apiKey.trim()) {
      setValidationResult({ valid: false, message: 'API key kosong' });
      return;
    }
    if (!model.trim()) {
      setValidationResult({ valid: false, message: 'Model wajib diisi' });
      return;
    }

    setValidating(true);
    setValidationResult(null);

    try {
      const res = await fetch('/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message: 'test',
          api_key: apiKey.trim(),
          provider: provider,
          base_url: baseUrl.trim(),
          model: model.trim(),
        }),
      });

      const data = await res.json();

      if (res.ok && !data.error && (data.response || data.action)) {
        setValidationResult({ valid: true, message: 'API key valid dan terhubung' });
      } else {
        setValidationResult({ 
          valid: false, 
          message: data.response || data.detail || 'API key tidak dapat terhubung' 
        });
      }
    } catch (err) {
      setValidationResult({ valid: false, message: `Koneksi gagal: ${err.message}` });
    } finally {
      setValidating(false);
    }
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <form className="modal" onClick={(e) => e.stopPropagation()} onSubmit={handleSubmit}>
        <h3>Pengaturan API</h3>
        <p className="muted">
          Konfigurasi koneksi ke LLM provider pilihan Anda.
          Semua field wajib diisi kecuali Base URL (sudah ada default).
        </p>

        <label className="field">
          <span>Provider</span>
          <select value={provider} onChange={(e) => handleProviderChange(e.target.value)}>
            <option value="openai">OpenAI</option>
            <option value="groq">Groq</option>
            <option value="deepseek">DeepSeek</option>
            <option value="gemini">Gemini</option>
            <option value="anthropic">Anthropic</option>
            <option value="openrouter">OpenRouter</option>
          </select>
        </label>

        <label className="field">
          <span>Model</span>
          <input
            type="text"
            value={model}
            onChange={(e) => setModel(e.target.value)}
            placeholder="gpt-4o-mini"
            required
          />
        </label>

        <label className="field">
          <span>API Key</span>
          <input
            type="password"
            value={apiKey}
            onChange={(e) => setApiKey(e.target.value)}
            placeholder="Paste API key di sini..."
            autoComplete="off"
            required
          />
        </label>

        <label className="field">
          <span>Base URL (opsional)</span>
          <input
            type="text"
            value={baseUrl}
            onChange={(e) => setBaseUrl(e.target.value)}
            placeholder="Default sesuai provider"
          />
        </label>

        {validationResult && (
          <div
            style={{
              padding: '0.75rem 1rem',
              borderRadius: 'var(--r-control)',
              background: validationResult.valid ? '#F2F8EA' : '#F8ECEC',
              color: validationResult.valid ? '#4A7B00' : '#B93535',
              fontSize: '0.8125rem',
            }}
          >
            {validationResult.message}
          </div>
        )}

        <div className="modal-actions">
          <button type="button" onClick={handleValidate} disabled={validating || !apiKey.trim() || !model.trim()}>
            {validating ? 'Memeriksa...' : 'Uji API'}
          </button>
          <button type="button" className="danger" onClick={handleDelete}>
            Hapus
          </button>
          <button type="submit" className="active">
            Simpan
          </button>
        </div>
      </form>
    </div>
  );
}
