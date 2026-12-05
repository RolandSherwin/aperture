import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import type { LiveRoute, LiveTier } from '../src/transport/live.ts';

export interface LlmOptions {
  tier: LiveTier;
  task: LiveRoute;
}

export interface LlmProvider {
  readonly name: string;
  readonly models: Record<LiveTier, string>;
  complete(systemPrompt: string, userPrompt: string, opts: LlmOptions): Promise<string>;
  close(): void;
}

export const PROVIDER_NAMES = ['claude-cli', 'openai-compat', 'stub'] as const;

export type ProviderName = (typeof PROVIDER_NAMES)[number];

const CALL_TIMEOUT_MS = 180_000;
const ERROR_TAIL = 300;
const CACHE_CAPACITY = 256;
const CLAUDE_BINARY = 'claude';
const CLAUDE_MODELS: Record<LiveTier, string> = { fast: 'haiku', deep: 'sonnet' };
const TIER_FLAGS: Record<LiveTier, readonly string[]> = { fast: ['--effort', 'low'], deep: [] };
export const WARM_SYSTEM_PROMPT =
  'You are a precise plan editor. Each message states its rules first and its material after; follow the rules exactly and reply with only what they ask for.';

export function claudeArgs(tier: LiveTier, systemPrompt: string): string[] {
  return [
    '-p',
    '--input-format',
    'stream-json',
    '--output-format',
    'stream-json',
    '--verbose',
    '--include-partial-messages',
    '--model',
    CLAUDE_MODELS[tier],
    '--system-prompt',
    systemPrompt,
    '--tools',
    '',
    '--strict-mcp-config',
    '--no-session-persistence',
    '--setting-sources',
    'local',
    '--disable-slash-commands',
    ...TIER_FLAGS[tier],
  ];
}

type StreamResult = { ok: true; text: string } | { ok: false; error: string };

export function streamResult(line: string): StreamResult | null {
  let event: unknown;
  try {
    event = JSON.parse(line);
  } catch {
    return null;
  }
  if (typeof event !== 'object' || event === null) return null;
  const { type, subtype, is_error: isError, result } = event as Record<string, unknown>;
  if (type !== 'result') return null;
  if (isError === true || subtype !== 'success' || typeof result !== 'string') {
    return { ok: false, error: typeof result === 'string' ? result : `claude -p ended with ${String(subtype)}` };
  }
  return { ok: true, text: result.trim() };
}

interface ClaudeRun {
  child: ChildProcessWithoutNullStreams;
  reply: Promise<string>;
  exited: () => boolean;
}

function launchClaude(binary: string, args: string[]): ClaudeRun {
  const child = spawn(binary, args, { cwd: tmpdir(), stdio: ['pipe', 'pipe', 'pipe'] });
  let exited = false;
  const reply = new Promise<string>((resolve, reject) => {
    let pending = '';
    let err = '';
    child.stdout.setEncoding('utf8').on('data', (chunk: string) => {
      pending += chunk;
      for (let newline = pending.indexOf('\n'); newline >= 0; newline = pending.indexOf('\n')) {
        const result = streamResult(pending.slice(0, newline));
        pending = pending.slice(newline + 1);
        if (result?.ok) resolve(result.text);
        else if (result) reject(new Error(`claude -p failed: ${result.error.slice(-ERROR_TAIL)}`));
      }
    });
    child.stderr.setEncoding('utf8').on('data', (chunk: string) => (err = (err + chunk).slice(-ERROR_TAIL)));
    child.stdin.on('error', reject);
    child.on('error', (error) => {
      exited = true;
      reject(error);
    });
    child.on('exit', (code, signal) => {
      exited = true;
      reject(new Error(`claude -p exited ${code ?? signal} before a result: ${err.trim()}`));
    });
  });
  reply.catch(() => {});
  return { child, reply, exited: () => exited };
}

async function converse(run: ClaudeRun, content: string): Promise<string> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`claude -p gave no result within ${CALL_TIMEOUT_MS}ms`)), CALL_TIMEOUT_MS);
  });
  try {
    run.child.stdin.write(`${JSON.stringify({ type: 'user', message: { role: 'user', content } })}\n`);
    return await Promise.race([run.reply, timeout]);
  } finally {
    clearTimeout(timer);
    run.child.stdin.end();
    run.child.kill();
  }
}

export function claudeCliProvider(binary = CLAUDE_BINARY): LlmProvider {
  const warmArgs = claudeArgs('fast', WARM_SYSTEM_PROMPT);
  let standby: ClaudeRun | null = launchClaude(binary, warmArgs);
  const takeWarm = (): ClaudeRun => {
    const ready = standby !== null && !standby.exited();
    if (!ready) console.error('aperture-bridge: the warm claude standby was not ready, so this call cold-starts');
    const run = ready && standby ? standby : launchClaude(binary, warmArgs);
    standby = launchClaude(binary, warmArgs);
    return run;
  };
  return {
    name: 'claude-cli',
    models: CLAUDE_MODELS,
    complete: (systemPrompt, userPrompt, { tier }) =>
      tier === 'fast'
        ? converse(takeWarm(), `${systemPrompt}\n\n${userPrompt}`)
        : converse(launchClaude(binary, claudeArgs('deep', systemPrompt)), userPrompt),
    close: () => {
      standby?.child.kill();
      standby = null;
    },
  };
}

export function cachedProvider(inner: LlmProvider, capacity = CACHE_CAPACITY): LlmProvider {
  const replies = new Map<string, Promise<string>>();
  return {
    name: inner.name,
    models: inner.models,
    close: () => inner.close(),
    complete(systemPrompt, userPrompt, opts) {
      const key = createHash('sha256').update(JSON.stringify([opts.tier, systemPrompt, userPrompt])).digest('hex');
      const known = replies.get(key);
      if (known) {
        replies.delete(key);
        replies.set(key, known);
        return known;
      }
      const reply = inner.complete(systemPrompt, userPrompt, opts);
      replies.set(key, reply);
      if (replies.size > capacity) replies.delete(replies.keys().next().value as string);
      reply.catch(() => {
        if (replies.get(key) === reply) replies.delete(key);
      });
      return reply;
    },
  };
}

interface ChatCompletion {
  choices?: Array<{ message?: { content?: unknown } }>;
}

export function openAiCompatProvider(url: string, key: string, model: string): LlmProvider {
  const endpoint = `${url.replace(/\/+$/, '')}/chat/completions`;
  return {
    name: 'openai-compat',
    models: { fast: model, deep: model },
    close: () => {},
    async complete(systemPrompt, userPrompt) {
      const response = await fetch(endpoint, {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${key}` },
        body: JSON.stringify({
          model,
          messages: [
            { role: 'system', content: systemPrompt },
            { role: 'user', content: userPrompt },
          ],
        }),
        signal: AbortSignal.timeout(CALL_TIMEOUT_MS),
      });
      if (!response.ok) throw new Error(`${endpoint} answered ${response.status}`);
      const content = ((await response.json()) as ChatCompletion).choices?.[0]?.message?.content;
      if (typeof content !== 'string') throw new Error(`${endpoint} returned no message content`);
      return content.trim();
    },
  };
}

const STUB_PLAN = [
  'Ship the smallest version that proves the idea to one team. It should take two weeks.',
  'Build it on the tools the team already runs. Nothing new goes into production.',
  'Roll it out to a second team once the first uses it daily. Each step waits on real usage.',
  'Measure weekly use and stop if it falls. A falling number means the idea is wrong.',
];

function planLines(userPrompt: string): Map<string, string> {
  return new Map([...userPrompt.matchAll(/^(p-\d+): (.*)$/gm)].map(([, id, text]) => [id, text]));
}

function field(userPrompt: string, label: string): string {
  return new RegExp(`^${label}: (.*)$`, 'm').exec(userPrompt)?.[1] ?? '';
}

function targetsOf(userPrompt: string): string[] {
  return (/in this order: (.*)$/m.exec(userPrompt)?.[1] ?? '').split(', ').filter((id) => id.length > 0);
}

function firstSentence(text: string): string {
  return /^.*?[.!?](?=\s|$)/.exec(text)?.[0] ?? text;
}

function stubReconcile(userPrompt: string): string {
  const plan = planLines(userPrompt);
  const ids = [...plan.keys()];
  const selected = field(userPrompt, 'Selected paragraphs').split(', ');
  const thought = field(userPrompt, 'Thought').replace(/[.!?]+$/, '');
  const downstream = ids[Math.max(...selected.map((id) => ids.indexOf(id))) + 1];
  const updates = Object.fromEntries([
    ...selected.map((id) => [id, `${plan.get(id)} It now holds that ${thought}.`]),
    ...(downstream ? [[downstream, `${plan.get(downstream)} This step follows the new direction.`]] : []),
  ]);
  return JSON.stringify({ updates, summary: 'Stub reconciled the selection and the paragraph after it.' });
}

const STUB_REPLIES: Record<LiveRoute, (userPrompt: string) => string> = {
  generate: () => JSON.stringify({ paragraphs: STUB_PLAN }),
  expand: (userPrompt) => {
    const plan = planLines(userPrompt);
    return JSON.stringify({
      paragraphs: targetsOf(userPrompt).map((id) => `${plan.get(id)} The stub spells out the mechanism behind it.`),
    });
  },
  condense: (userPrompt) => {
    const plan = planLines(userPrompt);
    const targets = targetsOf(userPrompt);
    const paragraphs = targets.length > 0 ? targets.map((id) => firstSentence(plan.get(id) ?? '')) : [firstSentence([...plan.values()][0])];
    return `\`\`\`json\n${JSON.stringify({ paragraphs })}\n\`\`\``;
  },
  reconcile: stubReconcile,
};

export function stubProvider(): LlmProvider {
  return {
    name: 'stub',
    models: { fast: 'stub', deep: 'stub' },
    close: () => {},
    complete: async (_systemPrompt, userPrompt, { task }) => STUB_REPLIES[task](userPrompt),
  };
}

function onPath(binary: string, path: string): boolean {
  return path.split(delimiter).some((dir) => dir.length > 0 && existsSync(join(dir, binary)));
}

function required(env: NodeJS.ProcessEnv, name: string): string {
  const value = env[name];
  if (!value) throw new Error(`aperture-bridge: openai-compat needs ${name}; set it or choose APERTURE_PROVIDER=claude-cli`);
  return value;
}

function chosen(env: NodeJS.ProcessEnv): ProviderName {
  const named = env.APERTURE_PROVIDER;
  if (named) {
    const known = PROVIDER_NAMES.find((name) => name === named);
    if (!known) throw new Error(`aperture-bridge: unknown APERTURE_PROVIDER ${named}; use one of ${PROVIDER_NAMES.join(', ')}`);
    return known;
  }
  if (env.APERTURE_API_URL && env.APERTURE_API_KEY) return 'openai-compat';
  if (onPath(CLAUDE_BINARY, env.PATH ?? '')) return 'claude-cli';
  throw new Error(
    'aperture-bridge: no LLM provider found; install the claude CLI, set APERTURE_API_URL, APERTURE_API_KEY and APERTURE_MODEL, or set APERTURE_PROVIDER=stub',
  );
}

export function resolveProvider(env: NodeJS.ProcessEnv): LlmProvider {
  const name = chosen(env);
  switch (name) {
    case 'claude-cli':
      return cachedProvider(claudeCliProvider());
    case 'openai-compat':
      return cachedProvider(
        openAiCompatProvider(required(env, 'APERTURE_API_URL'), required(env, 'APERTURE_API_KEY'), required(env, 'APERTURE_MODEL')),
      );
    case 'stub':
      return cachedProvider(stubProvider());
  }
}
