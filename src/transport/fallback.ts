import type { SpanNode } from '../core/types.ts';

const FALLBACK_ASIDES = [
  'meant precisely here, not as a loose figure of speech',
  'the exact sense the rest of the argument builds on',
  'a load-bearing term, since everything after it depends on it',
  'taken in its strict, checkable sense',
  'the part of the claim a skeptic would test first',
] as const;

const TRAILING = /^([\s\S]*?)([\s.!?,;:]*)$/;

function split(phrase: string): { body: string; tail: string } {
  const [, body, tail] = TRAILING.exec(phrase) ?? [phrase, phrase, ''];
  return { body, tail };
}

function lowerLead(text: string): string {
  return /^[A-Z][a-z]/.test(text) ? text[0].toLowerCase() + text.slice(1) : text;
}

function clause(text: string): string {
  return split(text.trim()).body;
}

export function phraseKey(phrase: string): string {
  return split(phrase.trim()).body.toLowerCase();
}

export function elaborate(phrase: string, aside: string): string {
  const { body, tail } = split(phrase);
  return `${body} (${aside})${tail}`;
}

export function fallbackExpansion(phrase: string): string {
  const key = phraseKey(phrase);
  let hash = 0;
  for (const char of key) hash = (hash * 31 + char.charCodeAt(0)) % 9973;
  return elaborate(phrase, FALLBACK_ASIDES[hash % FALLBACK_ASIDES.length]);
}

export function objectionPosition(objection: string): string {
  return `your objection that ${lowerLead(clause(objection))}`;
}

export function alternativePosition(label: string): string {
  return `the choice to ${lowerLead(clause(label))}`;
}

export function fallbackRipple(target: SpanNode, position: string): string {
  return `${clause(target.text)}, at least until ${position} is settled.`;
}

export function fallbackRippleReason(position: string): string {
  return `Steered by ${position}.`;
}

export function fallbackPremise(span: SpanNode, objection: string): string {
  return `${clause(span.text)}, unless, as you object, ${lowerLead(clause(objection))}.`;
}
