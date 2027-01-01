import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { ErrorBoundary } from '@/components/ErrorBoundary';
import { installVitePreloadErrorHandler } from '@/lib/chunkReload';
import { App } from './App';
import './index.css';

installVitePreloadErrorHandler();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary label="Code Clarity">
      <App />
    </ErrorBoundary>
  </StrictMode>
);
