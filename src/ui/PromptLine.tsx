import { useState } from 'react';
import { COPY } from './copy.ts';

interface PromptLineProps {
  prompt: string;
  asking: string | null;
  editable: boolean;
  onAsk: (question: string) => void;
}

export function PromptLine({ prompt, asking, editable, onAsk }: PromptLineProps) {
  const [draft, setDraft] = useState<string | null>(null);

  if (asking !== null) {
    return (
      <p className="prompt is-asking" role="status">
        {asking}
      </p>
    );
  }
  if (!editable) return <p className="prompt">{prompt}</p>;
  if (draft === null) {
    return (
      <p className="prompt">
        <button type="button" className="prompt-ask" title={COPY.askLabel} onClick={() => setDraft('')}>
          <span className="prompt-text">{prompt}</span>
          <span className="prompt-cue" aria-hidden>
            {COPY.askCue} <kbd className="keycap">{COPY.enterKey}</kbd>
          </span>
        </button>
      </p>
    );
  }
  return (
    <form
      className="prompt"
      onSubmit={(event) => {
        event.preventDefault();
        const question = draft.trim();
        if (question.length === 0) return;
        setDraft(null);
        onAsk(question);
      }}
    >
      <input
        className="prompt-input"
        autoFocus
        value={draft}
        placeholder={COPY.askPlaceholder}
        aria-label={COPY.askLabel}
        onChange={(event) => setDraft(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Escape') setDraft(null);
        }}
        onBlur={() => setDraft(null)}
      />
    </form>
  );
}
