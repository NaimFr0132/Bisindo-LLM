import React from 'react';
import { createRoot } from 'react-dom/client';
import AppChat from './AppChat.jsx';
import AdminApp from './AdminApp.jsx';
import './styles.css';
import './chat.css';

const PORTAL = { '/superadmin': 'owner', '/admin': 'admin' }[location.pathname.replace(/\/+$/, '')];

createRoot(document.getElementById('root')).render(PORTAL ? <AdminApp portal={PORTAL} /> : <AppChat />);
