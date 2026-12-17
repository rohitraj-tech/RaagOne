import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './app/App';
import './styles.css';

const root = document.getElementById('root');

if (!root) {
  throw new Error('PulseLite could not find its app root.');
}

createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
