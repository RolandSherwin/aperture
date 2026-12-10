import type { RedirectPredictor, RedirectSpan, RedirectSuggestion } from "./types.ts";

export const REDIRECT_SUGGESTION_COUNT = 3;
const DEFAULT_CACHE_CAPACITY = 64;

type Alternatives = ReadonlyArray<readonly [RegExp, string]>;

const CACHE_ALTERNATIVES: Alternatives = [
  [/\bredis\b/i, "Valkey"],
  [/\bvalkey\b/i, "Redis"],
  [/\bmemcached?\b/i, "Redis"],
  [/\bcdn\b/i, "edge KV"],
];
const DATABASE_ALTERNATIVES: Alternatives = [
  [/\bpostgres(?:ql)?\b/i, "SQLite"],
  [/\bmysql\b/i, "Postgres"],
  [/\bmongo(?:db)?\b/i, "Postgres"],
  [/\bdynamo(?:db)?\b/i, "Postgres"],
  [/\bsqlite\b/i, "Postgres"],
];
const PROTOCOL_ALTERNATIVES: Alternatives = [
  [/\bgraphql\b/i, "REST"],
  [/\bgrpc\b/i, "REST"],
  [/\brest(?:ful)?\b/i, "gRPC"],
  [/\bwebhooks?\b/i, "polling"],
];

const alternativeIn = (text: string, alternatives: Alternatives) =>
  alternatives.find(([pattern]) => pattern.test(text))?.[1] ?? null;

const chip = (label: string, direction: string): RedirectSuggestion => ({ label, direction });

interface RedirectDomain {
  readonly signal: RegExp;
  readonly suggest: (text: string) => ReadonlyArray<RedirectSuggestion>;
}

const REDIRECT_DOMAINS: ReadonlyArray<RedirectDomain> = [
  {
    signal: /\b(?:cach(?:e|es|ed|ing)|redis|valkey|memcached?|invalidat\w*|ttl|cdn)\b/i,
    suggest: (text) => {
      const alternative = alternativeIn(text, CACHE_ALTERNATIVES) ?? "an in-process LRU";
      return [
        chip("Use local SQLite", "use a local SQLite database instead of a separate cache"),
        chip(`Compare with ${alternative}`, `compare it with ${alternative}`),
        chip("Skip caching layer", "drop the caching layer and show whether it is needed"),
      ];
    },
  },
  {
    signal:
      /\b(?:databases?|db|sql|postgres(?:ql)?|mysql|sqlite|mongo(?:db)?|dynamo(?:db)?|schemas?|indexes|migrations?|quer(?:y|ies)|orm|transactions?|storage)\b/i,
    suggest: (text) => {
      const alternative = alternativeIn(text, DATABASE_ALTERNATIVES) ?? "SQLite";
      return [
        chip(`Compare with ${alternative}`, `compare it with ${alternative}`),
        chip("Simplify the schema", "simplify the data model to the fewest tables that work"),
        chip("Use an append-only log", "store it as an append-only event log instead"),
      ];
    },
  },
  {
    signal:
      /\b(?:apis?|endpoints?|rest(?:ful)?|graphql|grpc|rpc|microservices?|services?|architecture|event[- ]driven|queues?|webhooks?|kafka|pub\/?sub|monolith|backend|frontend)\b/i,
    suggest: (text) => {
      const protocol = alternativeIn(text, PROTOCOL_ALTERNATIVES);
      return [
        /\bmicroservices?\b/i.test(text)
          ? chip("Start as a monolith", "start as a single monolith and split later")
          : chip("Fewer moving parts", "cut the design down to the fewest moving parts"),
        /\b(?:event[- ]driven|queues?|kafka|pub\/?sub|async\w*)\b/i.test(text)
          ? chip("Make it synchronous", "make the flow synchronous and explicit")
          : chip("Make it event-driven", "make the flow event-driven"),
        protocol
          ? chip(`Use ${protocol} instead`, `use ${protocol} instead`)
          : chip("Contract first", "design the interface contract before the implementation"),
      ];
    },
  },
  {
    signal:
      /(?:^|\n)\s*(?:\d+[.)]|[-*•])\s+\S|\b(?:steps?|first|then|next|finally|phases?|milestones?|plan|roadmap)\b/i,
    suggest: () => [
      chip("Fewer steps", "reach the same result in fewer steps"),
      chip("Riskiest step first", "reorder the plan to tackle the riskiest step first"),
      chip("Smallest shippable slice", "cut it to the smallest slice that can ship"),
    ],
  },
  {
    signal:
      /\b(?:latenc(?:y|ies)|p\d{2}|throughput|performance|perf|slow|fast|costs?|pricing|budget|memory|cpu|milliseconds|ms|scal(?:e|es|ing|able)|bottleneck\w*)\b|\$\d/i,
    suggest: () => [
      chip("Optimize for cost", "optimize for cost rather than speed"),
      chip("Measure first", "measure where the time actually goes before changing anything"),
      chip("Accept slower, simpler", "accept a slower path if it is much simpler"),
    ],
  },
  {
    signal:
      /\b(?:should|must|always|never|best|better|worse|trade-?offs?|instead|recommend\w*|prefer\w*|guarantee\w*|because)\b/i,
    suggest: () => [
      chip("Argue the opposite", "argue the opposite position as strongly as possible"),
      chip("What breaks first?", "find what breaks first under real use"),
      chip("Steelman the alternative", "steelman the strongest alternative"),
    ],
  },
];

const FALLBACK_SUGGESTIONS: ReadonlyArray<RedirectSuggestion> = [
  chip("Simpler approach", "find a simpler approach"),
  chip("Opposite take", "take the opposite position and test it"),
  chip("Explain for a newcomer", "explain it for someone new to the topic"),
];

function fillSuggestions(
  groups: ReadonlyArray<ReadonlyArray<RedirectSuggestion>>,
): ReadonlyArray<RedirectSuggestion> {
  const seen = new Set<string>();
  const result: RedirectSuggestion[] = [];
  for (const suggestion of groups.flat()) {
    if (result.length === REDIRECT_SUGGESTION_COUNT) break;
    if (seen.has(suggestion.label)) continue;
    seen.add(suggestion.label);
    result.push(suggestion);
  }
  return result;
}

export function predictRedirectSuggestions(span: RedirectSpan): ReadonlyArray<RedirectSuggestion> {
  const matching = (text: string) =>
    REDIRECT_DOMAINS.filter((domain) => domain.signal.test(text)).map((domain) =>
      domain.suggest(text),
    );
  return fillSuggestions([
    ...matching(span.selection),
    ...matching(span.context),
    FALLBACK_SUGGESTIONS,
  ]);
}

export function mergeRedirectSuggestions(
  predicted: ReadonlyArray<RedirectSuggestion>,
  baseline: ReadonlyArray<RedirectSuggestion>,
): ReadonlyArray<RedirectSuggestion> {
  return fillSuggestions([predicted.filter((suggestion) => suggestion.label.trim()), baseline]);
}

function spanHash({ selection, context }: RedirectSpan): string {
  let hash = 0x811c9dc5;
  const text = `${selection}\u0000${context}`;
  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }
  return `${(hash >>> 0).toString(16)}:${text.length}`;
}

export function createCachedRedirectPredictor(
  predictor: RedirectPredictor,
  capacity = DEFAULT_CACHE_CAPACITY,
): RedirectPredictor {
  const cache = new Map<string, Promise<ReadonlyArray<RedirectSuggestion>>>();
  return {
    predict: (span) => {
      const key = spanHash(span);
      const cached = cache.get(key);
      if (cached) {
        cache.delete(key);
        cache.set(key, cached);
        return cached;
      }
      const pending = predictor.predict(span);
      pending.catch(() => {
        if (cache.get(key) === pending) cache.delete(key);
      });
      cache.set(key, pending);
      const oldest = cache.keys().next().value;
      if (cache.size > capacity && oldest !== undefined) cache.delete(oldest);
      return pending;
    },
  };
}
