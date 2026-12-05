import { useState } from 'react';
import { COPY } from './copy.ts';

interface PromptLineProps {
  busy: boolean;
  onAsk: (question: string) => void;
}

export function PromptLine({ busy, onAsk }: PromptLineProps) {
  const [draft, setDraft] = useState('');

  return (
    <form
      className={busy ? 'prompt is-asking' : 'prompt'}
      onSubmit={(event) => {
        event.preventDefault();
        const question = draft.trim();
        if (question.length === 0 || busy) return;
        setDraft('');
        onAsk(question);
      }}
    >
      <label className="visually-hidden" htmlFor="prompt-input">
        {COPY.askLabel}
      </label>
      <input
        id="prompt-input"
        className="prompt-input"
        value={draft}
        placeholder={COPY.askPlaceholder}
        autoComplete="off"
        onChange={(event) => setDraft(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Escape') event.currentTarget.blur();
        }}
      />
    </form>
  );
}
