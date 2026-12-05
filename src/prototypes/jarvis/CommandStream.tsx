import { Mic } from 'lucide-react';
import { useCallback, useState, type CSSProperties } from 'react';
import { PROTO_COPY, type DialAction } from './copy.ts';
import { JarvisDial } from './JarvisDial.tsx';
import type { KnobOption } from './reply.ts';
import { toggled } from './sets.ts';
import { StreamBlock, type BlockView } from './StreamBlock.tsx';
import { THREAD, TURN_STAGGER_MS, type BlockId } from './thread.ts';
import { useForkBranches } from './useForkBranches.ts';
import { useJarvisDial } from './useJarvisDial.ts';
import './commandStream.css';

const FLIPPED: Record<KnobOption, KnobOption> = { rolling: 'blueGreen', blueGreen: 'rolling' };
const NO_VIEW: BlockView = new Set();

export function CommandStream() {
  const [option, setOption] = useState<KnobOption>('rolling');
  const [views, setViews] = useState<Partial<Record<BlockId, BlockView>>>({});
  const { stateOf, launch, revert } = useForkBranches();

  const act = useCallback(
    (block: BlockId, action: DialAction) => {
      if (action === 'flip') setOption((now) => FLIPPED[now]);
      else if (action === 'fork') launch(block);
      else setViews((all) => ({ ...all, [block]: toggled(all[block] ?? NO_VIEW, action) }));
    },
    [launch],
  );

  const { dial, aim, open, close, commit } = useJarvisDial(act);

  return (
    <main className="stream">
      <p className="stream-cue">{PROTO_COPY.holdCue}</p>
      {THREAD.map((turn, index) => (
        <article
          key={index}
          className="turn"
          data-role={turn.role}
          style={{ '--turn-delay': `${index * TURN_STAGGER_MS}ms` } as CSSProperties}
        >
          <header className="turn-who">
            {turn.role === 'user' ? PROTO_COPY.you : PROTO_COPY.agent}
            {turn.role === 'user' && turn.voice && (
              <span className="turn-voice">
                <Mic size={11} />
                {PROTO_COPY.voice}
              </span>
            )}
          </header>
          {turn.role === 'user' ? (
            <p className="turn-text">{turn.text}</p>
          ) : (
            turn.blocks.map((block) => (
              <StreamBlock
                key={block}
                block={block}
                option={option}
                onOption={setOption}
                view={views[block] ?? NO_VIEW}
                fork={stateOf(block)}
                onRevertFork={() => revert(block)}
                onTrigger={(event) => {
                  const box = event.currentTarget.getBoundingClientRect();
                  open(block, box.left + box.width / 2, box.top + box.height / 2, false);
                }}
              />
            ))
          )}
        </article>
      ))}
      {dial && <JarvisDial dial={dial} aim={aim} onCommit={commit} onClose={close} />}
    </main>
  );
}
