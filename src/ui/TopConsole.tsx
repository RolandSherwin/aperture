import { Check, FileText, Moon, Network, RotateCcw, Sun, Undo2, X } from 'lucide-react';
import type { ZoomLevel } from '../core/types.ts';

export type ViewMode = 'living' | 'spatial';
export type ThemeMode = 'dark' | 'light';

interface TopConsoleProps {
  mode: ViewMode;
  onModeChange: (mode: ViewMode) => void;
  zoomScale: number;
  zoomLevel: ZoomLevel;
  inSkeletonView: boolean;
  onSelectZoomLevel: (level: ZoomLevel) => void;
  onEnterSkeleton: () => void;
  pendingCount: number;
  onAcceptAll: () => void;
  onRejectAll: () => void;
  canUndo: boolean;
  onUndo: () => void;
  onReset: () => void;
  theme: ThemeMode;
  onToggleTheme: () => void;
  transportName: string;
  transportCalls: number;
}

const ZOOM_PILLS: Array<{ level: ZoomLevel; short: string; label: string }> = [
  { level: 0, short: 'L0', label: 'Gist' },
  { level: 1, short: 'L1', label: 'Standard' },
  { level: 2, short: 'L2', label: 'Deep' },
];

export function TopConsole({
  mode,
  onModeChange,
  zoomScale,
  zoomLevel,
  inSkeletonView,
  onSelectZoomLevel,
  onEnterSkeleton,
  pendingCount,
  onAcceptAll,
  onRejectAll,
  canUndo,
  onUndo,
  onReset,
  theme,
  onToggleTheme,
  transportName,
  transportCalls,
}: TopConsoleProps) {
  const scalePercent = Math.round(((zoomScale - 0.55) / (1.45 - 0.55)) * 100);

  return (
    <header className="top-console">
      <div className="console-left">
        <div className="brand-mark">
          <svg
            className="brand-icon"
            width="18"
            height="18"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.75"
            aria-hidden="true"
          >
            <circle cx="12" cy="12" r="9.5" />
            <circle cx="12" cy="12" r="3.2" />
            <path d="M12 2.5L14.8 9.2" />
            <path d="M21.5 12L14.8 14.8" />
            <path d="M12 21.5L9.2 14.8" />
            <path d="M2.5 12L9.2 9.2" />
          </svg>
          <span className="brand-name">Aperture</span>
        </div>

        <div className="console-divider" />

        <div className="segmented-control" role="tablist" aria-label="View concept">
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'living'}
            className={`seg-btn ${mode === 'living' ? 'is-active' : ''}`}
            onClick={() => onModeChange('living')}
          >
            <FileText size={13} />
            <span>Concept A: Living Doc</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'spatial'}
            className={`seg-btn ${mode === 'spatial' ? 'is-active' : ''}`}
            onClick={() => onModeChange('spatial')}
          >
            <Network size={13} />
            <span>Concept B: Spatial Skeleton</span>
          </button>
        </div>
      </div>

      <div className="console-center">
        <div className="zoom-telemetry" aria-label="Semantic zoom controls">
          <div className="zoom-scale-readout">
            <span className="mono-metric">{zoomScale.toFixed(2)}×</span>
            <span className="zoom-meter" aria-hidden="true">
              <span className="zoom-meter-fill" style={{ width: `${scalePercent}%` }} />
            </span>
          </div>

          <div className="zoom-pills">
            {mode === 'spatial' && (
              <button
                type="button"
                className={`zoom-pill ${inSkeletonView ? 'is-active is-skeleton' : ''}`}
                onClick={onEnterSkeleton}
                title="Zoom out to 2D claim dependency DAG (<0.80×)"
              >
                <span className="zoom-pill-code">DAG</span>
                <span className="zoom-pill-name">Skeleton</span>
              </button>
            )}
            {ZOOM_PILLS.map((pill) => {
              const active = !inSkeletonView && zoomLevel === pill.level;
              return (
                <button
                  key={pill.level}
                  type="button"
                  className={`zoom-pill ${active ? 'is-active' : ''}`}
                  onClick={() => onSelectZoomLevel(pill.level)}
                >
                  <span className="zoom-pill-code">{pill.short}</span>
                  <span className="zoom-pill-name">{pill.label}</span>
                </button>
              );
            })}
          </div>
        </div>
      </div>

      <div className="console-right">
        {pendingCount > 0 && (
          <div className="pending-pill">
            <span className="pending-dot" />
            <span className="pending-label">
              {pendingCount} {pendingCount === 1 ? 'ripple' : 'ripples'} pending
            </span>
            <button
              type="button"
              className="mini-action is-accept"
              onClick={onAcceptAll}
              title="Accept all proposed ripple patches"
            >
              <Check size={12} />
              <span>Accept All</span>
            </button>
            <button
              type="button"
              className="mini-action is-reject"
              onClick={onRejectAll}
              title="Reject all proposed ripple patches"
            >
              <X size={12} />
              <span>Reject All</span>
            </button>
          </div>
        )}

        <div className="console-actions">
          <button
            type="button"
            className="icon-btn"
            onClick={onUndo}
            disabled={!canUndo}
            title="Undo last document change (Cmd/Ctrl+Z)"
          >
            <Undo2 size={14} />
            <span>Undo</span>
          </button>
          <button
            type="button"
            className="icon-btn"
            onClick={onReset}
            title="Reset trace to initial state"
          >
            <RotateCcw size={13} />
            <span>Reset</span>
          </button>
          <button
            type="button"
            className="icon-btn is-square"
            onClick={onToggleTheme}
            aria-label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} theme`}
            title={`Switch to ${theme === 'dark' ? 'light' : 'dark'} theme`}
          >
            {theme === 'dark' ? <Sun size={14} /> : <Moon size={14} />}
          </button>
        </div>

        <div
          className="transport-badge"
          title="Active transport adapter and call counter (semantic zoom uses 0 transport calls)"
        >
          <span className="transport-dot" />
          <span>
            {transportName} · 0ms · {transportCalls} {transportCalls === 1 ? 'call' : 'calls'}
          </span>
        </div>
      </div>
    </header>
  );
}
