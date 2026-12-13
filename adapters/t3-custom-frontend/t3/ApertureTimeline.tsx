// Aperture's glue for T3 Code's web app. scripts/build-t3.mjs copies this file and Aperture's
// built bundle into apps/web/src/aperture/ of a T3 Code checkout; it is not T3 Code source.
//
// Each edit runs in a side chat of its own: T3 forks the thread (with its whole conversation) into
// a side chat, the edit's request goes there as a plain human message, and its reply is folded back
// into the passage it edits. Side chats run beside a busy agent and beside each other. When an edit
// settles, T3's merge-back hands it to the main chat's next turn, one edit at a time, so the main
// agent learns what changed. With Aperture off, the side chats stay in T3's own side chat list.
import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import { CommandId, type EnvironmentId, type MessageId, type ScopedThreadRef, type ThreadId } from "@t3tools/contracts";
import { serializeAssistantCitation } from "@t3tools/shared/assistantCitations";
import { useEffect, useMemo, useRef, useState } from "react";

import { useStableCallback } from "../hooks/useStableCallback";
import { newMessageId, newThreadId, randomUUID } from "../lib/utils";
import type { TimelineEntry } from "../session-logic";
import { useAssistantMessageText, useThreadProjection, useThreadShells, waitForThreadShell } from "../state/entities";
import { threadEnvironment } from "../state/threads";
import { useAtomCommand } from "../state/use-atom-command";
import { useOrchestrationCommand } from "../state/use-orchestration-command";
// @ts-expect-error -- Aperture's bundle ships as plain JavaScript.
import { foldedTurnIds, mountApertureInT3, shownWhileStreaming, splitAperturePrompt } from "./bundle/aperture.js";

// Aperture takes its ink, surface and accent from T3 Code's theme, so an edited passage reads like the rest.
const THEME = {
  "--aperture-host-ink": "var(--foreground)",
  "--aperture-host-surface": "var(--background)",
  "--aperture-host-accent": "var(--primary)",
};

/** The context record an edit's message carries: Aperture's own request, kept off the page and away from the model. */
const EDIT_KIND = "aperture-edit";
/** A side chat asks before it acts: an edit rewrites text and has no business changing files. */
const EDIT_RUNTIME_MODE = "approval-required";
const CITATION_MAX = 8_000;
const CITATION_CONTEXT = 32;

interface Turn {
  readonly id: string;
  readonly role: "user" | "assistant" | "activity";
  readonly text: string;
  readonly streaming: boolean;
  readonly notice?: string;
}

interface EditRequest {
  readonly marker: { mode: "replace" | "attach"; op: string; scope: "phrase" | "section"; target: string; start: number; end: number; label: string };
  readonly citedText: string;
  readonly instruction: string;
  readonly note: string;
  readonly prompt: string;
}

/** One edit's side chat as Aperture needs it: its request, its reply so far, and how its run stands. */
interface EditChat {
  readonly id: ThreadId;
  readonly createdAt: string;
  readonly prompt: string;
  readonly reply: string;
  readonly streaming: boolean;
  /** The run whose result merge-back hands to the main chat, once it has ended well. */
  readonly settledRunId: string | null;
  /** Why the edit did not land, in one plain line; the passage stays as it was. */
  readonly failure: string | null;
  /** What a running edit waits on, in one plain line. */
  readonly waiting: string | null;
}

type MessageEntry = Extract<TimelineEntry, { kind: "message" }>;
type Projection = NonNullable<ReturnType<typeof useThreadProjection>>["projection"];

/**
 * `live` is the growing text of the message that is streaming, which the timeline entry does not carry.
 * While the thread works on a request that has no reply yet, an `activity` turn stands in for the
 * reply, so Aperture folds an edit request into its turn from the moment it is sent.
 */
function turnsOf(entries: ReadonlyArray<TimelineEntry>, working: boolean, live?: { id: string; text: string }): Turn[] {
  const turns: Turn[] = entries.flatMap((entry) =>
    entry.kind === "message" && entry.message.role !== "system"
      ? [
          {
            id: entry.message.id,
            role: entry.message.role,
            text: live?.id === entry.message.id ? live.text : entry.message.text,
            streaming: entry.message.streaming,
          },
        ]
      : [],
  );
  if (working && turns.at(-1)?.role === "user") turns.push({ id: "aperture:working", role: "activity", text: "", streaming: true });
  return turns;
}

/**
 * An edit's side chat as two turns after the main thread's: its request, then its reply, or a stand-in
 * while it works or once it failed. A failed edit never shows its partial reply: the passage stays as it was.
 */
function editTurns(chat: EditChat): Turn[] {
  const request: Turn = { id: `aperture-edit:${chat.id}`, role: "user", text: chat.prompt, streaming: false };
  const standIn = (streaming: boolean, notice: string | null): Turn => ({
    id: `aperture-edit:${chat.id}:working`,
    role: "activity",
    text: "",
    streaming,
    ...(notice ? { notice } : {}),
  });
  if (chat.failure) return [request, standIn(false, chat.failure)];
  if (chat.reply && !chat.waiting) return [request, { id: `aperture-edit:${chat.id}:reply`, role: "assistant", text: chat.reply, streaming: chat.streaming }];
  if (chat.streaming) return [request, standIn(true, chat.waiting)];
  return [request];
}

const ENDED = new Set(["completed", "failed", "interrupted", "cancelled", "rolled_back"]);
const DETAILS = "Its side chat keeps the details.";
const FAILED: Readonly<Record<string, string>> = {
  failed: `the agent stopped with an error. ${DETAILS}`,
  interrupted: `it was stopped before it finished. ${DETAILS}`,
  cancelled: `it was stopped before it finished. ${DETAILS}`,
  rolled_back: `it was rolled back. ${DETAILS}`,
  completed: `the agent finished without an answer. ${DETAILS}`,
};

/** Reads an edit out of its side chat: the request's record, every reply message after it joined, and the run. */
function readEditChat(id: ThreadId, createdAt: string, projection: Projection): EditChat | null {
  const requestIndex = projection.messages.findIndex(
    (message) => message.role === "user" && (message.context?.records ?? []).some((record) => record.kind === EDIT_KIND),
  );
  if (requestIndex === -1) return null;
  const request = projection.messages[requestIndex]!;
  const record = request.context!.records.find((entry) => entry.kind === EDIT_KIND) as { payload?: { prompt?: unknown } };
  const prompt = typeof record.payload?.prompt === "string" ? record.payload.prompt : null;
  if (!prompt) return null;
  const run = projection.runs.find((entry) => entry.userMessageId === request.id) ?? projection.runs.at(-1);
  const ended = run ? ENDED.has(run.status) : false;
  // A reply that ran a tool arrives as several messages: what the agent said before the tool is work,
  // as T3 shows it, and the last message is the answer. While the run goes on, core's rule decides how
  // much of it stands in the passage.
  const latest = projection.messages.slice(requestIndex + 1).findLast((message) => message.role === "assistant" && message.text.trim())?.text ?? "";
  const reply = shownWhileStreaming(latest, ended);
  const settledRunId = run && run.status === "completed" && reply ? run.id : null;
  const failure = ended && !settledRunId ? (FAILED[run!.status] ?? FAILED.failed!) : null;
  // A side chat asks before it acts, so a run can stop on a question only a person can answer.
  const asking = !ended && projection.runtimeRequests.some((entry) => entry.status === "pending");
  const waiting = asking ? "Waiting for your answer in its side chat" : null;
  return { id, createdAt, prompt, reply, streaming: !ended, settledRunId, failure, waiting };
}

/** Feeds one side chat's edit up to the timeline; a component so each chat subscribes to its own thread. */
function EditChatFeed(props: { environmentId: EnvironmentId; id: ThreadId; createdAt: string; onChange: (id: ThreadId, chat: EditChat | null) => void }) {
  const { environmentId, id, createdAt, onChange } = props;
  const threadRef = useMemo(() => scopeThreadRef(environmentId, id), [environmentId, id]);
  const thread = useThreadProjection(threadRef);
  const chat = useMemo(() => (thread ? readEditChat(id, createdAt, thread.projection) : null), [thread, id, createdAt]);
  useEffect(() => onChange(id, chat), [chat, id, onChange]);
  return null;
}

/** The request as the side chat's agent and any person reading it see it: the action, T3's own quote, the reply's form. */
function editMessage(edit: EditRequest, environmentId: EnvironmentId, threadId: ThreadId, source: string | undefined): string {
  const { marker, citedText } = edit;
  // T3's quote link points into the message as first written; a quote from a later version of it
  // (text an earlier edit wrote) goes as a plain blockquote instead.
  const fits =
    citedText.length <= CITATION_MAX && marker.end > marker.start && citedText.trim().length > 0 && source?.slice(marker.start, marker.end) === citedText;
  const quote = fits
    ? serializeAssistantCitation({
        version: 1,
        environmentId,
        threadId,
        messageId: marker.target as MessageId,
        text: citedText,
        start: marker.start,
        end: marker.end,
        prefix: source?.slice(Math.max(0, marker.start - CITATION_CONTEXT), marker.start) ?? "",
        suffix: source?.slice(marker.end, marker.end + CITATION_CONTEXT) ?? "",
      })
    : citedText
        .split("\n")
        .map((line) => `> ${line}`)
        .join("\n");
  const form =
    marker.mode === "attach"
      ? "Reply with only what should follow the quoted passage, in the same Markdown style."
      : marker.scope === "section"
        ? "The quote is a whole section, heading included. Reply with only the new section, heading included, in the same Markdown style, so it can take the old one's place."
        : "Reply with only the new version of the quoted passage, in the same Markdown style, so it can take the old one's place.";
  const note = edit.note ? `\n\n${edit.note}` : "";
  return `${marker.label}: ${edit.instruction}${note}\n\n${quote}\n\n${form}`;
}

/** The timeline without the edit requests and replies Aperture shows inside the turn they edit. */
export function useApertureVisibleEntries(entries: ReadonlyArray<TimelineEntry>, working: boolean): ReadonlyArray<TimelineEntry> {
  return useMemo(() => {
    const folded: ReadonlySet<string> = foldedTurnIds(turnsOf(entries, working));
    return folded.size === 0 ? entries : entries.filter((entry) => entry.kind !== "message" || !folded.has(entry.message.id));
  }, [entries, working]);
}

/**
 * Aperture's ring and edit chrome over this thread's assistant messages; it renders nothing of its own
 * into T3's tree but one feed per edit side chat. `send` is the timeline's own "send this text as the
 * user" path, used for anything that is not an in-place edit.
 */
export function ApertureTimeline(props: {
  threadKey: string;
  threadRef: ScopedThreadRef | null;
  entries: ReadonlyArray<TimelineEntry>;
  working: boolean;
  send: ((text: string) => Promise<void>) | undefined;
}) {
  const { threadKey, threadRef, entries, working } = props;
  const forkSideChat = useAtomCommand(threadEnvironment.forkSideChat, { reportFailure: false });
  const mergeBack = useAtomCommand(threadEnvironment.mergeBack, { reportFailure: false });
  const setRuntimeMode = useOrchestrationCommand(threadEnvironment.setRuntimeMode, { reportFailure: false });
  const startTurn = useOrchestrationCommand(threadEnvironment.startTurn, { reportFailure: false });

  // Edits this client started whose side chat has not reached it yet, so the passage shows work at once.
  const [pending, setPending] = useState<ReadonlyMap<ThreadId, EditChat>>(new Map());
  const [chats, setChats] = useState<ReadonlyMap<ThreadId, EditChat>>(new Map());
  const latestEntries = useRef(entries);
  latestEntries.current = entries;

  const onChat = useStableCallback((id: ThreadId, chat: EditChat | null) =>
    setChats((current) => {
      // The thread's projection changes on every streamed piece; only a change in the edit counts.
      if (JSON.stringify(current.get(id) ?? null) === JSON.stringify(chat)) return current;
      const next = new Map(current);
      if (chat) next.set(id, chat);
      else next.delete(id);
      return next;
    }),
  );

  const runEdit = async (edit: EditRequest) => {
    if (!threadRef) return;
    const { environmentId, threadId } = threadRef;
    const id = newThreadId();
    const createdAt = new Date().toISOString();
    const start: EditChat = { id, createdAt, prompt: edit.prompt, reply: "", streaming: true, settledRunId: null, failure: null, waiting: null };
    const fail = (failure: string) => setPending((current) => new Map(current).set(id, { ...start, streaming: false, failure }));
    setPending((current) => new Map(current).set(id, start));
    const fork = await forkSideChat({
      environmentId,
      input: { commandId: CommandId.make(randomUUID()), sourceThreadId: threadId, targetThreadId: id, title: `Aperture: ${edit.marker.label}` },
    });
    if (fork._tag === "Failure") return fail(`no side chat could be opened for it.`);
    if (!(await waitForThreadShell(scopeThreadRef(environmentId, id)))) return fail(`its side chat did not reach this window. ${DETAILS}`);
    const mode = await setRuntimeMode({ environmentId, input: { threadId: id, runtimeMode: EDIT_RUNTIME_MODE, createdAt } });
    if (mode._tag === "Failure") return fail(`its side chat could not be set to ask before acting. ${DETAILS}`);
    const source = latestEntries.current.find((entry): entry is MessageEntry => entry.kind === "message" && entry.message.id === edit.marker.target)?.message.text;
    const turn = await startTurn({
      environmentId,
      input: {
        threadId: id,
        message: {
          messageId: newMessageId(),
          role: "user",
          text: editMessage(edit, environmentId, threadId, source),
          attachments: [],
          context: {
            version: 1,
            records: [{ version: 1, kind: EDIT_KIND, contextId: `aperture-edit-${randomUUID()}`, label: edit.marker.label, payload: { prompt: edit.prompt } }],
          } as never,
        },
        titleSeed: `${edit.marker.label}: ${edit.citedText.replace(/\s+/gu, " ").slice(0, 60)}`,
        runtimeMode: EDIT_RUNTIME_MODE,
        interactionMode: "default",
        createdAt,
        resendUntilAnswered: true,
      },
    });
    if (turn._tag === "Failure") return fail(`the request did not reach its side chat. ${DETAILS}`);
  };

  const send = useStableCallback((prompt: string) => {
    const edits = splitAperturePrompt(prompt) as ReadonlyArray<EditRequest> | null;
    if (!edits || !threadRef) {
      // Aperture's wire text is never a message: a request this glue cannot read is dropped, not shown raw.
      if (/<!-- aperture:/u.test(prompt)) return console.error("[aperture] an edit request this window cannot read was not sent");
      props.send?.(prompt).catch((error: unknown) => console.error("[aperture] the request was not sent", error));
      return;
    }
    for (const edit of edits) {
      runEdit(edit).catch((error: unknown) => console.error("[aperture] the edit did not start", error));
    }
  });

  // This thread's side chats that carry an edit; T3 keeps them out of its sidebar.
  const shells = useThreadShells();
  const editThreads = useMemo(
    () =>
      threadRef
        ? shells
            .filter((shell) => shell.lineage.sideChat === true && shell.lineage.parentThreadId === threadRef.threadId && shell.environmentId === threadRef.environmentId)
            .toSorted((left, right) => left.createdAt.localeCompare(right.createdAt))
        : [],
    [shells, threadRef],
  );

  // An edit's reply has no row of its own, so nothing else on the page reads its text while it streams.
  const streaming = entries.findLast(
    (entry): entry is MessageEntry => entry.kind === "message" && entry.message.role === "assistant" && entry.message.streaming,
  );
  const liveText = useAssistantMessageText(streaming ? threadRef : null, streaming?.projectedItem?.item.id);
  const turns = useMemo(() => {
    const main = turnsOf(entries, working, streaming && liveText !== null ? { id: streaming.message.id, text: liveText } : undefined);
    const known = editThreads.flatMap((shell) => chats.get(shell.id) ?? pending.get(shell.id) ?? []);
    const waiting = [...pending.values()].filter((chat) => !chats.has(chat.id) && !editThreads.some((shell) => shell.id === chat.id));
    return [...main, ...[...known, ...waiting].flatMap(editTurns)];
  }, [entries, working, streaming, liveText, editThreads, chats, pending]);

  // Edits the reader undid; an undone edit is not handed to the main chat (a redo hands it over again).
  const [undone, setUndone] = useState<ReadonlySet<string>>(new Set());
  // Merge-back holds one edit at a time: hand the oldest settled one over whenever the slot is free.
  const mainThread = useThreadProjection(threadRef);
  const merging = useRef(new Set<string>());
  useEffect(() => {
    if (!threadRef || !mainThread) return;
    const transfers = mainThread.projection.contextTransfers.filter((transfer) => transfer.type === "merge_back");
    if (transfers.some((transfer) => !["consumed", "failed", "superseded"].includes(transfer.status))) return;
    const handed = new Set(transfers.filter((transfer) => transfer.status !== "failed").map((transfer) => transfer.sourceThreadId as string));
    const next = editThreads
      .map((shell) => chats.get(shell.id))
      .find((chat) => chat?.settledRunId && !handed.has(chat.id) && !merging.current.has(chat.id) && !undone.has(`aperture-edit:${chat.id}`));
    if (!next?.settledRunId) return;
    merging.current.add(next.id);
    void mergeBack({
      environmentId: threadRef.environmentId,
      input: { sourceThreadId: next.id, targetThreadId: threadRef.threadId, runId: next.settledRunId as never },
    }).then((result) => {
      // A refused merge (another one slipped in first) is tried again when the slot frees.
      if (result._tag === "Failure") merging.current.delete(next.id);
    });
  }, [threadRef, mainThread, editThreads, chats, mergeBack, undone]);

  const mounted = useRef<{ setTurns: (turns: ReadonlyArray<Turn>) => void; noteHost: (host: { threadKnown: boolean }) => void } | null>(null);
  const latest = useRef(turns);
  latest.current = turns;
  // A timeline with no way to send (a read-only view) shows its edits, opens no ring and says so.
  const canSend = props.send !== undefined;
  useEffect(() => {
    for (const [name, value] of Object.entries(THEME)) document.documentElement.style.setProperty(name, value);
    const mount = mountApertureInT3({ threadKey, send: canSend ? send : undefined });
    mounted.current = mount;
    mount.setTurns(latest.current);
    const readUndone = () => setUndone((current) => {
      const next: ReadonlySet<string> = mount.undoneIds();
      return next.size === current.size && [...next].every((id) => current.has(id)) ? current : next;
    });
    readUndone();
    const stopUndone = mount.subscribeStored(readUndone);
    return () => {
      stopUndone();
      mounted.current = null;
      mount.dispose();
    };
  }, [threadKey, send, canSend]);
  useEffect(() => mounted.current?.setTurns(turns), [turns]);
  // The trail records whether this timeline knows its thread: without it an edit cannot start.
  const threadKnown = threadRef !== null;
  useEffect(() => mounted.current?.noteHost({ threadKnown }), [threadKnown, threadKey, canSend]);
  return (
    <>
      {editThreads.map((shell) => (
        <EditChatFeed key={shell.id} environmentId={shell.environmentId} id={shell.id} createdAt={shell.createdAt} onChange={onChat} />
      ))}
    </>
  );
}
