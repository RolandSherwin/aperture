import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import {
  buildCondensePrompt,
  buildExpandPrompt,
  buildGeneratePrompt,
  buildReconcilePrompt,
  GENERATED_PARAGRAPHS,
  zoomReplyCount,
  type LlmPrompt,
  type PlanParagraph,
  type ZoomRequest,
} from '../src/core/prompts.ts';
import type { ZoomScope } from '../src/core/zoom.ts';
import type { LiveHealth, LiveParagraphs, LiveRoute, LiveRoutes, LiveTier } from '../src/transport/live.ts';
import { resolveProvider, type LlmProvider } from './providers.ts';

export const BRIDGE_HOST = '127.0.0.1';
export const BRIDGE_PORT = 5182;
const PREFIX = '/api/aperture/';
const MAX_BODY_BYTES = 64 * 1024;
const MAX_PLAN_PARAGRAPHS = 24;
const LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost', '[::1]']);
const BRACKETS = /[()[\]{}]/;
const ZOOM_SCOPES: readonly ZoomScope[] = ['paragraphs', 'plan'];
const ROUTE_TIERS: Record<LiveRoute, LiveTier> = { generate: 'deep', expand: 'fast', condense: 'fast', reconcile: 'fast' };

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

function text(value: unknown, field: string): string {
  if (typeof value !== 'string' || value.trim().length === 0) throw new BridgeError(400, `${field} must be a non-empty string`);
  return value.trim();
}

function planOf(body: Fields): PlanParagraph[] {
  const { plan } = body;
  if (!Array.isArray(plan) || plan.length === 0 || plan.length > MAX_PLAN_PARAGRAPHS) {
    throw new BridgeError(400, `plan must list 1 to ${MAX_PLAN_PARAGRAPHS} paragraphs`);
  }
  const paragraphs = plan.map((item, index) => {
    const paragraph = record(item, `plan[${index}]`, 400);
    return { id: text(paragraph.id, `plan[${index}].id`), text: text(paragraph.text, `plan[${index}].text`) };
  });
  if (new Set(paragraphs.map((p) => p.id)).size !== paragraphs.length) throw new BridgeError(400, 'plan paragraph ids must be unique');
  return paragraphs;
}

function idsOf(body: Fields, field: string, plan: readonly PlanParagraph[]): string[] {
  const value = body[field];
  if (!Array.isArray(value) || value.length === 0) throw new BridgeError(400, `${field} must list at least one paragraph id`);
  const ids = value.map((id, index) => text(id, `${field}[${index}]`));
  const unknown = ids.find((id) => !plan.some((paragraph) => paragraph.id === id));
  if (unknown !== undefined) throw new BridgeError(400, `${field} names ${unknown}, which is not in the plan`);
  if (new Set(ids).size !== ids.length) throw new BridgeError(400, `${field} repeats a paragraph id`);
  return ids;
}

function zoomOf(body: Fields): ZoomRequest {
  const plan = planOf(body);
  const scope = ZOOM_SCOPES.find((known) => known === body.scope);
  if (!scope) throw new BridgeError(400, `scope must be one of ${ZOOM_SCOPES.join(', ')}`);
  return { plan, targetIds: idsOf(body, 'targetIds', plan), scope };
}

function prose(value: unknown, field: string): string {
  if (typeof value !== 'string' || value.trim().length === 0) throw new BridgeError(502, `The LLM returned no ${field}`);
  if (BRACKETS.test(value)) throw new BridgeError(502, `The LLM put brackets in ${field}`);
  return value.trim();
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

function paragraphsOf(reply: Fields, count: { min: number; max: number }): LiveParagraphs {
  const { paragraphs } = reply;
  if (!Array.isArray(paragraphs)) throw new BridgeError(502, 'The LLM returned no paragraphs list');
  if (paragraphs.length < count.min || paragraphs.length > count.max) {
    const wanted = count.min === count.max ? `${count.min}` : `${count.min} to ${count.max}`;
    throw new BridgeError(502, `The LLM wrote ${paragraphs.length} paragraphs, not ${wanted}`);
  }
  return { paragraphs: paragraphs.map((item, index) => prose(item, `paragraphs[${index}]`)) };
}

type Handler<R extends LiveRoute> = (body: Fields, provider: LlmProvider) => Promise<LiveRoutes[R][1]>;

async function askJson(provider: LlmProvider, prompt: LlmPrompt, task: LiveRoute): Promise<Fields> {
  const reply = await provider.complete(prompt.system, prompt.user, { tier: ROUTE_TIERS[task], task }).catch((error: unknown) => {
    throw new BridgeError(502, `${provider.name} failed: ${error instanceof Error ? error.message : String(error)}`);
  });
  return llmJson(reply, task);
}

async function zoom(body: Fields, provider: LlmProvider, task: 'expand' | 'condense'): Promise<LiveParagraphs> {
  const request = zoomOf(body);
  const prompt = task === 'expand' ? buildExpandPrompt(request) : buildCondensePrompt(request);
  const count = zoomReplyCount(request);
  return paragraphsOf(await askJson(provider, prompt, task), { min: count, max: count });
}

const HANDLERS: { [R in LiveRoute]: Handler<R> } = {
  async generate(body, provider) {
    const prompt = buildGeneratePrompt({ question: text(body.prompt, 'prompt') });
    return paragraphsOf(await askJson(provider, prompt, 'generate'), GENERATED_PARAGRAPHS);
  },
  expand: (body, provider) => zoom(body, provider, 'expand'),
  condense: (body, provider) => zoom(body, provider, 'condense'),
  async reconcile(body, provider) {
    const plan = planOf(body);
    const request = {
      plan,
      selectedIds: idsOf(body, 'selectedIds', plan),
      highlight: text(body.highlight, 'highlight'),
      thought: text(body.thought, 'thought'),
    };
    const reply = await askJson(provider, buildReconcilePrompt(request), 'reconcile');
    const updates = Object.entries(record(reply.updates, 'The LLM updates', 502)).map(([id, value]) => {
      if (!plan.some((paragraph) => paragraph.id === id)) throw new BridgeError(502, `The LLM updated ${id}, which is not in the plan`);
      return [id, prose(value, `updates.${id}`)] as const;
    });
    if (updates.length === 0) throw new BridgeError(502, 'The LLM changed no paragraph');
    return { updates: Object.fromEntries(updates), summary: prose(reply.summary, 'summary') };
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
  process.once('SIGINT', () => {
    provider.close();
    process.exit(130);
  });
  console.log(`aperture-bridge listening on ${bridge.url}${PREFIX} with ${provider.name} (${provider.models.fast} / ${provider.models.deep})`);
}
