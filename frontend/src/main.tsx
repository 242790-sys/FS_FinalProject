import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
// Global styles first so component stylesheets (imported by App's tree) can override them.
import './styles/global.css';
import App from './App';
import { FirstVisitIntro } from './components/intro/FirstVisitIntro';

const root = document.getElementById('root');
if (!root) throw new Error('Missing #root element');

createRoot(root).render(
  <StrictMode>
    <App />
    <FirstVisitIntro />
  </StrictMode>,
);
