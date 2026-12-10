import React, { useCallback, useEffect, useState } from 'react';
import './admin.css';

// Halaman admin ISYARA: /superadmin untuk owner, /admin untuk admin. Sesi disimpan di cookie HttpOnly oleh server, bukan di JS.
async function api(path, options = {}) {
  const res = await fetch(`/api/admin${path}`, {
    credentials: 'same-origin',
    ...options,
    headers: { 'Content-Type': 'application/json', ...options.headers },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(typeof data.detail === 'string' ? data.detail : `Gagal (${res.status})`);
    err.status = res.status;
    throw err;
  }
  return data;
}

const post = (path, body) => api(path, { method: 'POST', body: JSON.stringify(body ?? {}) });
const del = (path) => api(path, { method: 'DELETE' });

// Muat data + keadaan memuat/error. reload() memanggil ulang.
function useData(path) {
  const [state, setState] = useState({ data: undefined, error: null });
  const reload = useCallback(() => {
    setState({ data: undefined, error: null });
    api(path).then((data) => setState({ data, error: null }), (e) => setState({ data: null, error: e.message }));
  }, [path]);
  useEffect(reload, [reload]);
  return { ...state, reload };
}

function Status({ state, empty, children }) {
  if (state.error) return <p className="admin-error" role="alert">{state.error}</p>;
  if (state.data === undefined) return <p className="admin-muted">Memuat...</p>;
  if (state.data.length === 0) return <p className="admin-muted">{empty}</p>;
  return children(state.data);
}

function Field({ label, ...props }) {
  return (
    <label className="admin-field">
      <span>{label}</span>
      <input {...props} />
    </label>
  );
}

function AuthForm({ title, submitLabel, withConfirm, onSubmit, note, heading: Heading = 'h1', className = 'admin-card admin-auth' }) {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);

  const submit = async (e) => {
    e.preventDefault();
    if (withConfirm && password !== confirm) return setError('Kata sandi tidak sama');
    setBusy(true);
    setError(null);
    try {
      await onSubmit(username.trim(), password);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <form className={`${className} admin-form`} onSubmit={submit}>
      <Heading>{title}</Heading>
      {note && <p className="admin-muted">{note}</p>}
      <Field label="Username" value={username} onChange={(e) => setUsername(e.target.value)} autoComplete="username" required />
      <Field label="Kata sandi" type="password" value={password} onChange={(e) => setPassword(e.target.value)}
        autoComplete={withConfirm ? 'new-password' : 'current-password'} required />
      {withConfirm && (
        <Field label="Ulangi kata sandi" type="password" value={confirm} onChange={(e) => setConfirm(e.target.value)}
          autoComplete="new-password" required />
      )}
      {error && <p className="admin-error" role="alert">{error}</p>}
      <button type="submit" className="admin-primary" disabled={busy}>{busy ? 'Memproses...' : submitLabel}</button>
    </form>
  );
}

function Conversations() {
  const list = useData('/conversations');
  const [open, setOpen] = useState(null);
  const [detail, setDetail] = useState({ data: undefined, error: null });

  const show = (id) => {
    setOpen(id);
    setDetail({ data: undefined, error: null });
    api(`/conversations/${id}`).then((data) => setDetail({ data, error: null }), (e) => setDetail({ data: null, error: e.message }));
  };

  return (
    <div className="admin-split">
      <Status state={list} empty="Belum ada percakapan.">
        {(rows) => (
          <ul className="admin-list" aria-label="Semua percakapan">
            {rows.map((c) => (
              <li key={c.id}>
                <button type="button" className="sidebar-item" aria-current={open === c.id} onClick={() => show(c.id)}>
                  {c.title || '(tanpa judul)'}
                  {!c.client_id && <span className="admin-tag">lama</span>}
                </button>
              </li>
            ))}
          </ul>
        )}
      </Status>
      <section className="admin-card admin-reader" aria-label="Isi percakapan">
        {!open && <p className="admin-muted">Pilih percakapan untuk membaca isinya.</p>}
        {open && detail.error && <p className="admin-error" role="alert">{detail.error}</p>}
        {open && !detail.error && detail.data === undefined && <p className="admin-muted">Memuat...</p>}
        {detail.data && (
          <>
            <h2>{detail.data.title}</h2>
            {detail.data.messages.map((m, i) => (
              <div key={i} className={`admin-msg admin-msg-${m.role}`}>
                <span className="admin-role">{m.role === 'user' ? 'Pengguna' : m.role === 'notice' ? 'Pemberitahuan' : 'ISYARA'}</span>
                <p>{m.content}</p>
                {m.video?.word && <p className="admin-muted">Video: {m.video.word}</p>}
              </div>
            ))}
          </>
        )}
      </section>
    </div>
  );
}

function Admins() {
  const users = useData('/users');
  const [error, setError] = useState(null);
  const [created, setCreated] = useState(null);
  const [formKey, setFormKey] = useState(0); // ganti key = kosongkan form setelah berhasil

  const remove = async (username) => {
    setError(null);
    try {
      await del(`/users/${username}`);
      users.reload();
    } catch (e) {
      setError(e.message);
    }
  };

  return (
    <div className="admin-stack">
      <AuthForm key={formKey} title="Tambah admin" submitLabel="Buat akun admin" withConfirm heading="h2" className="admin-card"
        note={created ? `Akun ${created} dibuat. Berikan username dan kata sandinya lewat jalur pribadi; admin masuk di ${location.origin}/admin` : 'Username huruf kecil, angka, atau _. Kata sandi minimal 10 karakter.'}
        onSubmit={async (username, password) => {
          await post('/users', { username, password });
          setCreated(username);
          setFormKey((k) => k + 1);
          users.reload();
        }} />

      <section className="admin-card">
        <h2>Daftar admin</h2>
        {error && <p className="admin-error" role="alert">{error}</p>}
        <Status state={users} empty="Belum ada admin.">
          {(rows) => (
            <table className="admin-table">
              <thead><tr><th>Username</th><th>Peran</th><th>Sejak</th><th><span className="sr-only">Aksi</span></th></tr></thead>
              <tbody>
                {rows.map((u) => (
                  <tr key={u.username}>
                    <td>{u.username}</td>
                    <td>{u.role}</td>
                    <td>{u.created_at.slice(0, 10)}</td>
                    <td>
                      {u.role !== 'owner' && (
                        <button type="button" className="settings-btn" onClick={() => remove(u.username)}>Cabut</button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Status>
      </section>
    </div>
  );
}

function Audit() {
  const audit = useData('/audit');
  return (
    <section className="admin-card">
      <h2>Catatan tindakan</h2>
      <Status state={audit} empty="Belum ada catatan.">
        {(rows) => (
          <table className="admin-table">
            <thead><tr><th>Waktu</th><th>Pelaku</th><th>Tindakan</th><th>Target</th></tr></thead>
            <tbody>
              {rows.map((e, i) => (
                <tr key={i}><td>{e.at.replace('T', ' ')}</td><td>{e.actor}</td><td>{e.action}</td><td>{e.target}</td></tr>
              ))}
            </tbody>
          </table>
        )}
      </Status>
    </section>
  );
}

// portal: 'owner' (/superadmin) atau 'admin' (/admin). Izin tetap diperiksa server; ini hanya pintu masuk.
const PORTALS = {
  owner: { path: '/superadmin', title: 'Ruang owner' },
  admin: { path: '/admin', title: 'Ruang peninjau' },
};

export default function AdminApp({ portal }) {
  const page = PORTALS[portal];
  const [me, setMe] = useState(undefined); // undefined = memuat, null = belum masuk
  const [meError, setMeError] = useState(null);
  const [tab, setTab] = useState(portal === 'owner' ? 'admin' : 'percakapan');

  useEffect(() => {
    const saved = localStorage.getItem('isyara_theme');
    if (saved) document.documentElement.dataset.theme = saved;
  }, []);

  const loadMe = useCallback(() => {
    setMeError(null);
    api('/me').then(setMe, (e) => (e.status === 401 ? setMe(null) : setMeError(e.message)));
  }, []);
  useEffect(loadMe, [loadMe]);

  const logout = async () => {
    try {
      await post('/logout');
      setMe(null);
    } catch (e) {
      setMeError(`Gagal keluar: ${e.message}`);
    }
  };

  const wrongDoor = me && (me.role === 'owner') !== (portal === 'owner');

  let body;
  if (meError) {
    body = (
      <div className="admin-card admin-auth">
        <p className="admin-error" role="alert">{meError}</p>
        <button type="button" className="settings-btn" onClick={loadMe}>Coba lagi</button>
      </div>
    );
  } else if (me === undefined) {
    body = <p className="admin-muted admin-center">Memuat...</p>;
  } else if (me === null) {
    body = (
      <AuthForm title={portal === 'owner' ? 'Masuk sebagai owner' : 'Masuk sebagai admin'} submitLabel="Masuk"
        onSubmit={async (username, password) => {
          await post('/login', { username, password });
          loadMe();
        }} />
    );
  } else if (wrongDoor) {
    const other = PORTALS[me.role === 'owner' ? 'owner' : 'admin'];
    body = (
      <div className="admin-card admin-auth">
        <p>Akun <b>{me.username}</b> adalah {me.role}, jadi masuk lewat {other.path}.</p>
        <a className="admin-primary" href={other.path}>Buka {other.path}</a>
      </div>
    );
  } else {
    const tabs = portal === 'owner'
      ? [['admin', 'Admin'], ['percakapan', 'Percakapan'], ['catatan', 'Catatan']]
      : [['percakapan', 'Percakapan']];
    body = (
      <>
        {tabs.length > 1 && (
          <nav className="admin-tabs" aria-label="Bagian">
            {tabs.map(([key, label]) => (
              <button key={key} type="button" className="settings-btn" aria-pressed={tab === key} onClick={() => setTab(key)}>{label}</button>
            ))}
          </nav>
        )}
        {tab === 'percakapan' && <Conversations />}
        {tab === 'admin' && <Admins />}
        {tab === 'catatan' && <Audit />}
      </>
    );
  }

  return (
    <div className="app-chat admin-page">
      <header className="admin-header">
        <div className="chat-brand">
          <b>ISYARA</b>
          <span className="chat-subtitle">{page.title}</span>
        </div>
        <div className="chat-actions">
          {me && <span className="admin-muted">{me.username} ({me.role})</span>}
          {me && <button type="button" className="settings-btn" onClick={logout}>Keluar</button>}
          <a className="settings-btn" href="/">Ke chat</a>
        </div>
      </header>
      <main className="admin-main">{body}</main>
    </div>
  );
}
