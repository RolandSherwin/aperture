import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { ApertureStage } from './ui/ApertureStage.tsx';
import './styles.css';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ApertureStage />
  </StrictMode>,
);
