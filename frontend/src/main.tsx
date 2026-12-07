import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { keepFocus } from './keepFocus';
import './styles.css';

keepFocus();

const root = document.getElementById('root');
if (!root) {
  throw new Error('index.html に id="root" の要素がありません');
}

createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
