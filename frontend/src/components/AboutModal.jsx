import React from 'react';
import logo from '../assets/logo.png';
import GradientASCII from './reactbits/GradientASCII.jsx';

export default function AboutModal({ open, onClose }) {
  if (!open) return null;
  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        className="modal about-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="about-title"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="about-banner" aria-hidden="true">
          <GradientASCII shape="eclipse" scale={1.3} flow={0} cellSize={10} dpr={1} />
          <img className="about-logo" src={logo} alt="" width="144" height="112" />
        </div>
        <h3 id="about-title">Tentang ISYARA</h3>
        <p className="about-text">
          ISYARA khusus membahas <b>fingerspelling BISINDO</b>: setiap kata dieja huruf demi huruf
          (A sampai Z) dengan tangan 3D. Aplikasi ini tidak menerjemahkan kata atau kalimat menjadi
          isyarat utuh.
        </p>
        <p className="about-text">
          Percakapan dibatasi pada bahasa isyarat, fenomena seputar teman-teman inklusi, dan
          fingerspelling. Pertanyaan di luar itu tidak dijawab.
        </p>
        <dl className="about-identity">
          <dt>Pengembang</dt>
          <dd>Na'im Fakhrudin</dd>
          <dt>Program studi</dt>
          <dd>Pendidikan Teknik Informatika</dd>
          <dt>Universitas</dt>
          <dd>Universitas Muhammadiyah Surakarta</dd>
        </dl>
        <div className="modal-actions">
          <button type="button" className="active" onClick={onClose} autoFocus>
            Tutup
          </button>
        </div>
      </div>
    </div>
  );
}
