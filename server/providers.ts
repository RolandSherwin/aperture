import { spawn } from 'node:child_process';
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
}

export const PROVIDER_NAMES = ['claude-cli', 'openai-compat', 'stub'] as const;

export type ProviderName = (typeof PROVIDER_NAMES)[number];

const CALL_TIMEOUT_MS = 180_000;
const ERROR_TAIL = 300;
const CLAUDE_BINARY = 'claude';
const CLAUDE_MODELS: Record<LiveTier, string> = { fast: 'haiku', deep: 'sonnet' };
const RESEARCH_TOOLS = 'WebSearch,WebFetch';
const CLAUDE_TOOLS: Record<LiveRoute, string> = {
  generate: '',
  expand: '',
  condense: '',
  steer: '',
  fork: RESEARCH_TOOLS,
};

export function claudeCliProvider(): LlmProvider {
  return {
    name: 'claude-cli',
    models: CLAUDE_MODELS,
    complete: (systemPrompt, userPrompt, { tier, task }) =>
      new Promise((resolve, reject) => {
        const child = spawn(
          CLAUDE_BINARY,
          [
            '-p',
            '--output-format',
            'text',
            '--model',
            CLAUDE_MODELS[tier],
            '--system-prompt',
            systemPrompt,
            '--tools',
            CLAUDE_TOOLS[task],
            '--allowedTools',
            CLAUDE_TOOLS[task],
            '--strict-mcp-config',
            '--no-session-persistence',
          ],
          { cwd: tmpdir(), stdio: ['pipe', 'pipe', 'pipe'], timeout: CALL_TIMEOUT_MS },
        );
        let out = '';
        let err = '';
        child.stdout.setEncoding('utf8').on('data', (chunk: string) => (out += chunk));
        child.stderr.setEncoding('utf8').on('data', (chunk: string) => (err += chunk));
        child.on('error', reject);
        child.on('close', (code, signal) => {
          if (code === 0) resolve(out.trim());
          else reject(new Error(`claude -p exited ${code ?? signal}: ${err.trim().slice(-ERROR_TAIL)}`));
        });
        child.stdin.end(userPrompt);
      }),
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

const STUB_PARAGRAPH = {
  sentences: [
    'Every answer starts from one premise that the rest of the paragraph leans on.',
    'That premise decides which evidence counts as relevant.',
    'The relevant evidence then supports a single practical conclusion.',
    'The conclusion holds only as long as the premise does.',
  ],
  edges: [
    { from: 0, to: 1, kind: 'premise' },
    { from: 1, to: 2, kind: 'supports' },
    { from: 0, to: 3, kind: 'premise' },
  ],
  statement: 'One premise picks the evidence, and the conclusion stands or falls with it.',
};

const STUB_FORK = {
  asked: 'What evidence would confirm this sentence?',
  steps: ['Forked with this sentence and its paragraph only.', 'Checked the claim against the reference docs.'],
  sources: [{ kind: 'docs', label: 'Reference docs · Stub provider' }],
  foldedProse: 'The reference docs confirm it for the stub provider.',
};

function lastValue(userPrompt: string): string {
  const last = userPrompt.split('\n').at(-1) ?? '';
  return last.slice(last.indexOf(': ') + 2).trim();
}

function firstSentence(text: string): string {
  return /^.*?[.!?](?=\s|$)/.exec(text)?.[0] ?? text;
}

const STUB_REPLIES: Record<LiveRoute, (userPrompt: string) => string> = {
  generate: () => JSON.stringify(STUB_PARAGRAPH),
  expand: (userPrompt) => `${lastValue(userPrompt)}, taken in its strict and checkable sense`,
  condense: (userPrompt) => firstSentence(lastValue(userPrompt)),
  steer: (userPrompt) => `${lastValue(userPrompt).replace(/[.!?]+$/, '')}, now that the position has changed.`,
  fork: () => `\`\`\`json\n${JSON.stringify(STUB_FORK)}\n\`\`\``,
};

export function stubProvider(): LlmProvider {
  return {
    name: 'stub',
    models: { fast: 'stub', deep: 'stub' },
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
      return claudeCliProvider();
    case 'openai-compat':
      return openAiCompatProvider(required(env, 'APERTURE_API_URL'), required(env, 'APERTURE_API_KEY'), required(env, 'APERTURE_MODEL'));
    case 'stub':
      return stubProvider();
  }
}
