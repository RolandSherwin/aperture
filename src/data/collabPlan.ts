import { createPlan, type LivingPlan } from '../core/plan.ts';

export interface ZoomLadder {
  brief: string;
  full: string;
  deep: string;
}

export interface RecordedReconcile {
  cues: readonly string[];
  example: string;
  updates: Readonly<Record<number, string>>;
  summary: string;
}

export interface PlanRecording {
  prompt: string;
  ladders: readonly ZoomLadder[];
  statement: string;
  reconciles: readonly RecordedReconcile[];
}

const GOAL: ZoomLadder = {
  brief:
    'Version one adds real-time co-editing of rich text and comments for up to 20 people, with every cursor visible within 150 milliseconds.',
  full: "We will add real-time co-editing to Draftboard so that up to 20 people can edit one document together and see each other's cursors within 150 milliseconds. Version one covers rich text and comments only, while tables and embedded media stay single-writer until we see how teams use them. Success means teams stop pasting drafts into chat to review them, which today sits behind roughly a third of our tickets about lost edits.",
  deep: "We will add real-time co-editing to Draftboard so that up to 20 people can edit one document together and see each other's cursors within 150 milliseconds, the point below which a remote keystroke feels like it happened in the room. Version one covers rich text and comments only, because both map onto a single ordered sequence of characters that merges cleanly, while tables and embedded media stay single-writer: a table is a grid whose rows and columns can be inserted concurrently, and merging two people splitting the same cell needs its own conflict rules we have not designed yet. The cap of 20 is not arbitrary, since our largest design-review meetings run to 14 people and every extra cursor adds presence traffic to the whole room. Success means teams stop pasting drafts into chat to review them: last quarter 412 of our 1,260 lost-edit tickets began with a reviewer editing a pasted copy, and that number is the one we will watch.",
};

const ARCHITECTURE: ZoomLadder = {
  brief:
    'Every client holds the document as a Yjs CRDT and trades binary updates through a stateless Go WebSocket relay that fans them out per document.',
  full: 'Each document becomes a Yjs CRDT that every client holds in memory, so edits merge without a central lock and keep working offline. Clients exchange updates over a WebSocket with a stateless relay tier written in Go, which fans each update out to everyone in the same document room. The relay never interprets the document; it only forwards binary updates and awareness messages such as cursors and selections.',
  deep: 'Each document becomes a Yjs CRDT that every client holds in memory, where every inserted character carries a unique id and a pointer to its left neighbour, so two people typing at the same spot converge on one order without asking a server for a lock and keep working through a dropped connection. We chose a CRDT over operational transform because transform needs a central server to order every operation, which would make the server stateful and turn every outage into frozen editors, and the price we accept is memory: a busy document keeps tombstones for deleted text, so a 40-page spec can hold several megabytes of history until compaction. Clients exchange updates over a WebSocket with a stateless relay tier written in Go, which keeps one room per document id and fans each update out to everyone in that room in a single pass. The relay never interprets the document; it only forwards binary updates and awareness messages such as cursors and selections, so when Maya types in Lisbon her update reaches Jun in Osaka after one hop through the nearest relay and merges locally on arrival.',
};

const ROLLOUT: ZoomLadder = {
  brief:
    'A worker compacts updates into Postgres snapshots every 30 seconds, and a per-workspace flag takes co-editing from internal teams to everyone over six weeks.',
  full: 'A snapshot worker folds the update stream into a compacted Yjs snapshot in Postgres every 30 seconds or 500 updates, whichever comes first, so a cold document loads from one row plus a short tail. We roll out behind a per-workspace flag: internal teams in week one, 5 percent of paying workspaces in week three, and everyone by week six if error budgets hold. Existing documents convert lazily the first time a second editor opens them.',
  deep: 'A snapshot worker folds the update stream into a compacted Yjs snapshot in Postgres every 30 seconds or 500 updates, whichever comes first, by applying the pending updates to the last snapshot, encoding the merged state once and writing it in the same transaction that trims the update log, so a cold document loads from one row plus a tail of at most 500 small updates instead of replaying its entire history. Snapshotting more often would cut load time further but multiply write traffic on our busiest documents, and 30 seconds keeps the worst cold load near 80 milliseconds in our staging replay of last month. We roll out behind a per-workspace flag: internal teams in week one, 5 percent of paying workspaces in week three, and everyone by week six if error budgets hold, with each step gated on a week of clean latency and merge metrics. Existing documents convert lazily the first time a second editor opens them, so the 3.1 million dormant documents in our archive never pay the conversion cost at all.',
};

const RISKS: ZoomLadder = {
  brief:
    'Rooms over 50 connections drop viewers to a read-only stream, and we roll back if p95 edit latency stays above 300 milliseconds for a full day.',
  full: 'The main risk is the relay becoming a hot spot when one document draws hundreds of viewers, so rooms above 50 connections move viewers to a read-only stream refreshed once per second. We track merge conflicts surfaced to users, p95 edit-to-render latency and snapshot load time, and we roll back the flag if p95 latency stays above 300 milliseconds for a full day. Lost-edit tickets should fall by half within a month of general availability.',
  deep: 'The main risk is the relay becoming a hot spot when one document draws hundreds of viewers, because fan-out cost grows with the square of a busy room: every keystroke goes to every connection, and every cursor move does too. Rooms above 50 connections therefore move viewers to a read-only stream that a separate worker refreshes once per second from the latest snapshot, which trades a one-second delay for viewers against keeping editors under the 150 millisecond target, as when an all-hands agenda draws 600 readers but only four editors. We track merge conflicts surfaced to users, p95 edit-to-render latency and snapshot load time on one dashboard per rollout stage, and we roll back the flag if p95 latency stays above 300 milliseconds for a full day, since a single bad hour is usually one overloaded relay node rather than the design. Lost-edit tickets should fall by half within a month of general availability, from about 420 a quarter to about 210.',
};

export const COLLAB_RECORDING: PlanRecording = {
  prompt: 'Plan real-time co-editing for Draftboard',
  ladders: [GOAL, ARCHITECTURE, ROLLOUT, RISKS],
  statement:
    'Draftboard will ship real-time co-editing on Yjs CRDTs behind a stateless Go relay with Postgres snapshots, judged by halving lost-edit tickets while p95 latency stays under 300 milliseconds.',
  reconciles: [
    {
      cues: ['managed', 'hosted', 'serverless', 'websocket servers'],
      example: 'We cannot run our own WebSocket servers; use a managed realtime service',
      summary: 'Swapped the Go relay for managed Liveblocks rooms; rollout and risks follow.',
      updates: {
        1: 'Each document becomes a Yjs CRDT that every client holds in memory, so edits merge without a central lock and keep working offline. Instead of running our own relay, clients connect to Liveblocks, a managed realtime service that hosts one room per document and fans each update out to everyone in it. We never operate a WebSocket server: Liveblocks forwards binary updates and awareness messages such as cursors and selections, and we pay per monthly active room instead of per relay node.',
        2: 'A webhook from Liveblocks hands each room’s update stream to a snapshot worker that folds it into a compacted Yjs snapshot in Postgres every 30 seconds or 500 updates, whichever comes first, so a cold document loads from one row plus a short tail. We roll out behind a per-workspace flag: internal teams in week one, 5 percent of paying workspaces in week three, and everyone by week six if error budgets and the Liveblocks bill hold. Existing documents convert lazily the first time a second editor opens them.',
        3: 'The main risk moves from our own hot spots to vendor dependence, so we cap rooms at the Liveblocks plan limit of 50 connections, move extra viewers to a read-only stream refreshed once per second, and keep the Postgres snapshots as the source of truth so we can leave the vendor. We track merge conflicts surfaced to users, p95 edit-to-render latency and the monthly room bill, and we roll back the flag if p95 latency stays above 300 milliseconds for a full day. Lost-edit tickets should fall by half within a month of general availability.',
      },
    },
    {
      cues: ['comment', '10 editors', 'ten editors', 'smaller'],
      example: 'Drop comments from version one and cap rooms at 10 editors',
      summary: 'Scoped v1 to rich text for 10 editors; the risk plan shrinks to match.',
      updates: {
        0: "We will add real-time co-editing to Draftboard so that up to 10 people can edit one document together and see each other's cursors within 150 milliseconds. Version one covers rich text only, while comments, tables and embedded media stay single-writer until the core merge path has run cleanly for a quarter. Success means teams stop pasting drafts into chat to review them, which today sits behind roughly a third of our tickets about lost edits.",
        3: 'With rooms capped at 10 editors, the relay risk becomes viewers rather than writers, so every connection past the tenth joins as a viewer on a read-only stream refreshed once per second. We track merge conflicts surfaced to users, p95 edit-to-render latency and snapshot load time, and we roll back the flag if p95 latency stays above 300 milliseconds for a full day. Lost-edit tickets should fall by half within a month of general availability, and comment-related tickets become the signal for when to bring comments into the next version.',
      },
    },
  ],
};

export function createCollabPlan(): LivingPlan {
  return createPlan({
    id: 'draftboard-collab',
    prompt: COLLAB_RECORDING.prompt,
    paragraphs: COLLAB_RECORDING.ladders.map((ladder) => ladder.full),
  });
}
