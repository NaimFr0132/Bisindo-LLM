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

export default function SettingsModal({ open, settings, onSave, onClear, onClose }) {
  const [provider, setProvider] = useState(settings.provider || 'openai');
  const [apiKey, setApiKey] = useState(settings.apiKey || '');
  const [baseUrl, setBaseUrl] = useState(settings.baseUrl || '');
  const [model, setModel] = useState(settings.model || '');

  if (!open) return null;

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

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <form className="modal" onClick={(e) => e.stopPropagation()} onSubmit={handleSubmit}>
        <h3>Pengaturan API Key LLM (SignLLM Planner)</h3>
        <div className="muted" style={{ fontSize: 11, lineHeight: 1.5 }}>
          API key disimpan di browser (localStorage) dan tidak akan hilang selama tidak dihapus.
          Dipakai untuk perencanaan gestur (koreksi ejaan, jeda antar kata, durasi huruf).
        </div>

        <label className="field">
          <span>Provider</span>
          <select value={provider} onChange={(e) => setProvider(e.target.value)}>
            <option value="openai">OpenAI</option>
            <option value="deepseek">DeepSeek</option>
            <option value="gemini">Gemini (OpenAI-compat)</option>
            <option value="custom">Custom / Lokal</option>
          </select>
        </label>

        <label className="field">
          <span>API Key</span>
          <input
            type="password"
            value={apiKey}
            onChange={(e) => setApiKey(e.target.value)}
            placeholder="sk-..."
            autoComplete="off"
          />
        </label>

        <label className="field">
          <span>Model (opsional)</span>
          <input
            type="text"
            value={model}
            onChange={(e) => setModel(e.target.value)}
            placeholder="gpt-4o-mini / deepseek-chat / gemini-2.0-flash"
          />
        </label>

        <label className="field">
          <span>Base URL (opsional, untuk custom/lokal)</span>
          <input
            type="text"
            value={baseUrl}
            onChange={(e) => setBaseUrl(e.target.value)}
            placeholder="https://api.openai.com/v1/chat/completions"
          />
        </label>

        <div className="modal-actions">
          <button type="button" className="danger" onClick={handleDelete}>
            Hapus API Key
          </button>
          <button type="button" onClick={onClose}>
            Batal
          </button>
          <button type="submit" className="active">
            Simpan
          </button>
        </div>
      </form>
    </div>
  );
}
