import { Check, Copy, Play, Undo2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { PROTO_COPY } from './copy.ts';
import { MorphText } from './MorphText.tsx';
import { REPLY, type KnobOption } from './reply.ts';
import './commandStrip.css';

type RunState = 'idle' | 'running' | 'ran' | 'undone';

const RUN_MS = 1100;
const COPIED_MS = 1400;
const ICON = 13;

interface CommandStripProps {
  option: KnobOption;
}

export function CommandStrip({ option }: CommandStripProps) {
  const command = REPLY.commands[option];
  const [run, setRun] = useState<RunState>('idle');
  const [copied, setCopied] = useState(false);

  useEffect(() => setRun('idle'), [option]);

  useEffect(() => {
    if (run !== 'running') return;
    const timer = window.setTimeout(() => setRun('ran'), RUN_MS);
    return () => window.clearTimeout(timer);
  }, [run]);

  useEffect(() => {
    if (!copied) return;
    const timer = window.setTimeout(() => setCopied(false), COPIED_MS);
    return () => window.clearTimeout(timer);
  }, [copied]);

  const copy = () => {
    void navigator.clipboard?.writeText(command.run).catch(() => undefined);
    setCopied(true);
  };

  const outcome = run === 'ran' ? command.effect : run === 'undone' ? command.undoEffect : null;

  return (
    <div className="command" data-run={run}>
      <div className="command-head">
        <span className="command-tag">{PROTO_COPY.needsYou}</span>
        <span className="command-host">{REPLY.host}</span>
      </div>
      <pre className="command-line">
        <MorphText text={`$ ${command.run}`} />
      </pre>
      <div className="command-actions">
        <button type="button" className="chip" onClick={copy}>
          {copied ? <Check size={ICON} /> : <Copy size={ICON} />}
          {copied ? PROTO_COPY.copied : PROTO_COPY.copy}
        </button>
        <button type="button" className="chip chip-primary" disabled={run === 'running'} onClick={() => setRun('running')}>
          <Play size={ICON} />
          {run === 'running' ? PROTO_COPY.running : PROTO_COPY.run}
        </button>
        <span className="undo-wrap">
          <button type="button" className="chip" disabled={run !== 'ran'} onClick={() => setRun('undone')}>
            <Undo2 size={ICON} />
            {run === 'undone' ? PROTO_COPY.undone : PROTO_COPY.undo}
          </button>
          <span className="undo-peek" role="tooltip">
            <span className="undo-peek-label">{PROTO_COPY.undoPreview}</span>
            <code>{command.undo}</code>
          </span>
        </span>
      </div>
      {outcome && (
        <p className="command-outcome" key={run}>
          {run === 'ran' ? PROTO_COPY.ran : PROTO_COPY.undone} · {outcome}
        </p>
      )}
    </div>
  );
}
