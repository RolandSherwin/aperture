import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import {
  buildCondensePrompt,
  buildExpandPrompt,
  buildForkPrompt,
  buildGeneratePrompt,
  buildSteerPrompt,
  GENERATED_SENTENCES,
  type LlmPrompt,
} from '../src/core/prompts.ts';
import type { CausalEdgeKind, SideBranchSourceKind } from '../src/core/types.ts';
import type { LiveEdge, LiveHealth, LiveRoute, LiveRoutes, LiveTier } from '../src/transport/live.ts';
import { resolveProvider, type LlmProvider } from './providers.ts';

export const BRIDGE_HOST = '127.0.0.1';
export const BRIDGE_PORT = 5182;
const PREFIX = '/api/aperture/';
const MAX_BODY_BYTES = 64 * 1024;
const CHARS_PER_TOKEN = 4;
const LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost', '[::1]']);
const BRACKETS = /[()[\]{}]/;
const EDGE_KINDS: readonly CausalEdgeKind[] = ['premise', 'supports', 'elaborates'];
const SOURCE_KINDS: readonly SideBranchSourceKind[] = ['docs', 'benchmark', 'paper', 'tool'];

class BridgeError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

type Fields = Record<string, unknown>;

function record(value: unknown, field: string, status: number): Fields {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) throw new BridgeError(status, `${field} must be an object`);
  return value as Fields;
}

function requestText(body: Fields, field: string): string {
  const value = body[field];
  if (typeof value !== 'string' || value.trim().length === 0) throw new BridgeError(400, `${field} must be a non-empty string`);
  return value.trim();
}

function requestCount(body: Fields, field: string): number {
  const value = body[field];
  if (!Number.isInteger(value) || (value as number) < 1) throw new BridgeError(400, `${field} must be a positive integer`);
  return value as number;
}

function prose(value: unknown, field: string): string {
  if (typeof value !== 'string' || value.trim().length === 0) throw new BridgeError(502, `The LLM returned no ${field}`);
  if (BRACKETS.test(value)) throw new BridgeError(502, `The LLM put brackets in ${field}`);
  return value.trim();
}

function proseList(value: unknown, field: string): string[] {
  if (!Array.isArray(value) || value.length === 0) throw new BridgeError(502, `The LLM returned no ${field}`);
  return value.map((item, index) => prose(item, `${field}[${index}]`));
}

function oneOf<T extends string>(value: unknown, kinds: readonly T[], field: string): T {
  const kind = kinds.find((k) => k === value);
  if (!kind) throw new BridgeError(502, `The LLM gave ${field} ${JSON.stringify(value)}, not one of ${kinds.join(', ')}`);
  return kind;
}

function llmJson(reply: string, task: LiveRoute): Fields {
  const start = reply.indexOf('{');
  const end = reply.lastIndexOf('}');
  try {
    return record(JSON.parse(reply.slice(start, end + 1)), `The ${task} reply`, 502);
  } catch (error) {
    if (error instanceof BridgeError) throw error;
    throw new BridgeError(502, `The LLM ${task} reply is not JSON`);
  }
}

function edges(value: unknown, count: number): LiveEdge[] {
  if (!Array.isArray(value)) throw new BridgeError(502, 'The LLM returned no edges list');
  return value.map((item, index) => {
    const edge = record(item, `edges[${index}]`, 502);
    const { from, to } = edge;
    if (!Number.isInteger(from) || !Number.isInteger(to) || (from as number) < 0 || (from as number) >= (to as number) || (to as number) >= count) {
      throw new BridgeError(502, `The LLM gave edges[${index}] ${JSON.stringify(edge)}, not an earlier-to-later sentence pair`);
    }
    return { from: from as number, to: to as number, kind: oneOf(edge.kind, EDGE_KINDS, `edges[${index}].kind`) };
  });
}

function estimatedTokens(prompt: LlmPrompt, reply: string): number {
  return Math.ceil((prompt.system.length + prompt.user.length + reply.length) / CHARS_PER_TOKEN);
}

type Handler<R extends LiveRoute> = (body: Fields, provider: LlmProvider) => Promise<LiveRoutes[R][1]>;

function ask(provider: LlmProvider, prompt: LlmPrompt, tier: LiveTier, task: LiveRoute): Promise<string> {
  return provider.complete(prompt.system, prompt.user, { tier, task }).catch((error: unknown) => {
    throw new BridgeError(502, `${provider.name} failed: ${error instanceof Error ? error.message : String(error)}`);
  });
}

const HANDLERS: { [R in LiveRoute]: Handler<R> } = {
  async generate(body, provider) {
    const reply = llmJson(await ask(provider, buildGeneratePrompt({ question: requestText(body, 'prompt') }), 'deep', 'generate'), 'generate');
    const sentences = proseList(reply.sentences, 'sentences');
    if (sentences.length < GENERATED_SENTENCES.min || sentences.length > GENERATED_SENTENCES.max) {
      throw new BridgeError(502, `The LLM wrote ${sentences.length} sentences, not ${GENERATED_SENTENCES.min} to ${GENERATED_SENTENCES.max}`);
    }
    return { sentences, edges: edges(reply.edges, sentences.length), statement: prose(reply.statement, 'statement') };
  },
  async expand(body, provider) {
    const prompt = buildExpandPrompt({
      paragraph: requestText(body, 'paragraph'),
      sentence: requestText(body, 'sentence'),
      phrase: requestText(body, 'phrase'),
    });
    return { text: prose(await ask(provider, prompt, 'fast', 'expand'), 'expansion') };
  },
  async condense(body, provider) {
    const prompt = buildCondensePrompt({
      paragraph: requestText(body, 'paragraph'),
      passage: requestText(body, 'passage'),
      sentences: requestCount(body, 'sentences'),
    });
    return { text: prose(await ask(provider, prompt, 'fast', 'condense'), 'condensed text') };
  },
  async steer(body, provider) {
    const prompt = buildSteerPrompt({
      premise: requestText(body, 'premise'),
      position: requestText(body, 'position'),
      dependent: requestText(body, 'dependent'),
    });
    return { text: prose(await ask(provider, prompt, 'fast', 'steer'), 'steered text') };
  },
  async fork(body, provider) {
    const prompt = buildForkPrompt({ paragraph: requestText(body, 'paragraph'), sentence: requestText(body, 'sentence') });
    const raw = await ask(provider, prompt, 'deep', 'fork');
    const reply = llmJson(raw, 'fork');
    if (!Array.isArray(reply.sources)) throw new BridgeError(502, 'The LLM returned no sources list');
    return {
      asked: prose(reply.asked, 'asked'),
      steps: proseList(reply.steps, 'steps'),
      sources: reply.sources.map((item, index) => {
        const source = record(item, `sources[${index}]`, 502);
        return { kind: oneOf(source.kind, SOURCE_KINDS, `sources[${index}].kind`), label: prose(source.label, `sources[${index}].label`) };
      }),
      foldedProse: prose(reply.foldedProse, 'foldedProse'),
      savedTokens: estimatedTokens(prompt, raw),
    };
  },
};

function isRoute(name: string): name is LiveRoute {
  return Object.hasOwn(HANDLERS, name);
}

function loopback(authority: string): boolean {
  try {
    return LOOPBACK_HOSTS.has(new URL(authority).hostname);
  } catch {
    return false;
  }
}

function refuseForeign(request: IncomingMessage): void {
  const host = request.headers.host ?? '';
  if (!loopback(`http://${host}`)) {
    throw new BridgeError(403, `aperture-bridge refused: Host ${host} is not loopback; call it through 127.0.0.1 or localhost`);
  }
  const origin = request.headers.origin;
  if (origin !== undefined && !loopback(origin)) {
    throw new BridgeError(403, `aperture-bridge refused: Origin ${origin} is not loopback; open Aperture from 127.0.0.1 or localhost`);
  }
}

async function readJson(request: IncomingMessage): Promise<Fields> {
  if (!(request.headers['content-type'] ?? '').startsWith('application/json')) {
    throw new BridgeError(415, 'aperture-bridge refused: send the body as application/json');
  }
  let size = 0;
  const chunks: Buffer[] = [];
  for await (const chunk of request) {
    size += (chunk as Buffer).length;
    if (size > MAX_BODY_BYTES) throw new BridgeError(413, `aperture-bridge refused: the body is over ${MAX_BODY_BYTES} bytes`);
    chunks.push(chunk as Buffer);
  }
  try {
    return record(JSON.parse(Buffer.concat(chunks).toString('utf8')), 'The request body', 400);
  } catch (error) {
    if (error instanceof BridgeError) throw error;
    throw new BridgeError(400, 'The request body is not JSON');
  }
}

async function answer(request: IncomingMessage, provider: LlmProvider): Promise<unknown> {
  refuseForeign(request);
  const path = new URL(request.url ?? '/', 'http://bridge').pathname;
  const name = path.startsWith(PREFIX) ? path.slice(PREFIX.length) : '';
  if (request.method === 'GET' && name === 'health') {
    return { ok: true, provider: provider.name, models: provider.models } satisfies LiveHealth;
  }
  if (request.method === 'POST' && isRoute(name)) {
    const handler = HANDLERS[name] as Handler<LiveRoute>;
    return handler(await readJson(request), provider);
  }
  throw new BridgeError(404, `aperture-bridge has no ${request.method} ${path}; use GET ${PREFIX}health or POST ${PREFIX}{${Object.keys(HANDLERS).join(',')}}`);
}

function send(response: ServerResponse, status: number, body: unknown): void {
  response.writeHead(status, { 'content-type': 'application/json' });
  response.end(JSON.stringify(body));
}

export interface RunningBridge {
  url: string;
  close(): Promise<void>;
}

export function startBridge(provider: LlmProvider, port = BRIDGE_PORT): Promise<RunningBridge> {
  const server = createServer((request, response) => {
    answer(request, provider).then(
      (body) => send(response, 200, body),
      (error: unknown) => {
        const status = error instanceof BridgeError ? error.status : 500;
        const message = error instanceof Error ? error.message : String(error);
        if (status >= 500) console.error(`aperture-bridge ${request.method} ${request.url} ${status}: ${message}`);
        send(response, status, { error: message });
      },
    );
  });
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, BRIDGE_HOST, () => {
      const { port: bound } = server.address() as AddressInfo;
      resolve({
        url: `http://${BRIDGE_HOST}:${bound}`,
        close: () =>
          new Promise<void>((done, fail) => {
            server.close((error) => (error ? fail(error) : done()));
            server.closeAllConnections();
          }),
      });
    });
  });
}

if (import.meta.main) {
  const provider = resolveProvider(process.env);
  const bridge = await startBridge(provider);
  console.log(`aperture-bridge listening on ${bridge.url}${PREFIX} with ${provider.name} (${provider.models.fast} / ${provider.models.deep})`);
}
