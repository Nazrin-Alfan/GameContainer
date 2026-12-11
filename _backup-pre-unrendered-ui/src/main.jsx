import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './index.css';
import App from './App.jsx';
import { InGameAiOverlay } from './components/InGameAiOverlay.jsx';
import { GameBarOverlay } from './components/GameBarOverlay.jsx';
import { PinnedHudOverlay } from './components/PinnedHudOverlay.jsx';
import { ErrorBoundary } from './components/ErrorBoundary.jsx';

const mode = new URLSearchParams(window.location.search).get('mode') || '';
if (mode === 'overlay' || mode === 'gamebar' || mode === 'hud') {
  document.documentElement.classList.add('overlay-mode');
}

function renderModeView() {
  if (mode === 'gamebar') return <GameBarOverlay />;
  if (mode === 'hud') return <PinnedHudOverlay />;
  if (mode === 'overlay') return <InGameAiOverlay />;
  return <App />;
}

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <ErrorBoundary>
      {renderModeView()}
    </ErrorBoundary>
  </StrictMode>
);
