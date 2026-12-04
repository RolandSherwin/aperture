import { paragraphRoots } from './density.ts';
import { renderSpan } from './span.ts';
import type { ApertureDocument, SpanId } from './types.ts';

export const OP_KINDS = ['expand', 'condense', 'redirect', 'fork', 'generate'] as const;

export type OpKind = (typeof OP_KINDS)[number];

export interface OpRange {
  spanId: SpanId;
  start: number;
  end: number;
}

export type OpTarget = readonly OpRange[] | 'paragraph';

export interface OpIntent {
  kind: OpKind;
  target: OpTarget;
}

export interface Op extends OpIntent {
  seq: number;
  startedAt: number;
}

export type OpHalt = 'cancelled' | 'superseded' | 'timeout';

export class OpHalted extends Error {
  readonly halt: OpHalt;

  constructor(halt: OpHalt, op: Op) {
    super(`Operation ${op.seq} (${op.kind}) ${halt}`);
    this.halt = halt;
  }
}

export class VacuousMutation extends Error {
  constructor(label: string) {
    super(`${label} changed nothing`);
  }
}

export const LIVE_TIMEOUT_MS = 25_000;

export interface OpClock {
  now: () => number;
  schedule: (run: () => void, ms: number) => () => void;
}

const systemClock: OpClock = {
  now: () => performance.now(),
  schedule: (run, ms) => {
    const timer = setTimeout(run, ms);
    return () => clearTimeout(timer);
  },
};

interface Entry {
  op: Op;
  controller: AbortController;
}

function overlaps(a: OpTarget, b: OpTarget): boolean {
  if (a === 'paragraph' || b === 'paragraph') return true;
  return a.some((left) => b.some((right) => left.spanId === right.spanId));
}

export class OpQueue {
  private seq = 0;
  private readonly entries = new Map<number, Entry>();
  private readonly controllers = new WeakMap<Op, AbortController>();
  private readonly clock: OpClock;
  private readonly timeoutMs: number;
  private readonly onChange: (ops: Op[]) => void;

  constructor(onChange: (ops: Op[]) => void = () => {}, clock: OpClock = systemClock, timeoutMs = LIVE_TIMEOUT_MS) {
    this.onChange = onChange;
    this.clock = clock;
    this.timeoutMs = timeoutMs;
  }

  active(): Op[] {
    return [...this.entries.values()].map(({ op }) => op);
  }

  begin(intent: OpIntent): Op {
    this.seq += 1;
    const op: Op = { ...intent, seq: this.seq, startedAt: this.clock.now() };
    for (const entry of [...this.entries.values()]) {
      if (overlaps(entry.op.target, op.target)) this.halt(entry, 'superseded');
    }
    const controller = new AbortController();
    this.controllers.set(op, controller);
    this.entries.set(op.seq, { op, controller });
    this.onChange(this.active());
    return op;
  }

  cancel(): Op[] {
    const halted = this.active();
    for (const entry of [...this.entries.values()]) this.halt(entry, 'cancelled');
    this.onChange(this.active());
    return halted;
  }

  async run<T>(op: Op, work: (signal: AbortSignal) => Promise<T>): Promise<T> {
    const controller = this.controllers.get(op);
    const entry = this.entries.get(op.seq);
    if (controller?.signal.aborted) throw controller.signal.reason;
    if (!controller || !entry) throw new RangeError(`Operation ${op.seq} is not waiting to run on this queue`);
    const { signal } = controller;
    const halted = new Promise<never>((_, reject) => {
      signal.addEventListener('abort', () => reject(signal.reason), { once: true });
    });
    const stopTimer = this.clock.schedule(() => this.halt(entry, 'timeout'), this.timeoutMs);
    try {
      const value = await Promise.race([work(signal), halted]);
      if (signal.aborted) throw signal.reason;
      return value;
    } finally {
      stopTimer();
      if (this.entries.get(op.seq) === entry) this.entries.delete(op.seq);
      this.onChange(this.active());
    }
  }

  private halt(entry: Entry, halt: OpHalt): void {
    this.entries.delete(entry.op.seq);
    entry.controller.abort(new OpHalted(halt, entry.op));
  }
}

function visibleState(doc: ApertureDocument): string {
  return JSON.stringify({
    prose: paragraphRoots(doc).map((id) => renderSpan(doc.spans, id)),
    digest: doc.digest,
    dials: doc.dials,
    patches: doc.patches.map(({ id, state, after }) => [id, state, after]),
    folds: doc.folds.map(({ id, state }) => [id, state]),
  });
}

export function requireChange(before: ApertureDocument, after: ApertureDocument, label: string): ApertureDocument {
  if (after === before || visibleState(after) === visibleState(before)) throw new VacuousMutation(label);
  return after;
}
