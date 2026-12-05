import { lazy, StrictMode, Suspense } from 'react';
import { createRoot } from 'react-dom/client';
import { ApertureStage } from './ui/ApertureStage.tsx';
import './styles.css';

const JarvisPrototypeShell = lazy(() =>
  import('./prototypes/jarvis/JarvisPrototypeShell.tsx').then((module) => ({ default: module.JarvisPrototypeShell })),
);

const onPrototypeRoute =
  window.location.pathname.startsWith('/prototypes') || new URLSearchParams(window.location.search).get('prototypes') === '1';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {onPrototypeRoute ? (
      <Suspense fallback={null}>
        <JarvisPrototypeShell />
      </Suspense>
    ) : (
      <ApertureStage />
    )}
  </StrictMode>,
);
