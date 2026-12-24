import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App.tsx';
import { AppErrorBoundary } from './ErrorBoundary.tsx';
import { applyDecorPreference, readDecorEnabled } from './decor.ts';
import { ToastProvider } from './ui.tsx';
import './styles.css';

applyDecorPreference(readDecorEnabled());

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ToastProvider>
      <AppErrorBoundary>
        <App />
      </AppErrorBoundary>
    </ToastProvider>
  </StrictMode>,
);
