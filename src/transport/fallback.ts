import type { SpanNode } from '../core/types.ts';

const FALLBACK_ASIDES = [
  'meant precisely here and not as a loose figure of speech',
  'in the exact sense the rest of the argument builds on',
  'a load-bearing term that everything after it depends on',
  'taken in its strict and checkable sense',
  'the part of the claim a skeptic would test first',
] as const;

const TRAILING = /^([\s\S]*?)([\s.!?,;:]*)$/;
const CLOSED_BY = /^\s*([.!?,;:]|$)/;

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

export function weave(phrase: string, continuation: string, following: string): string {
  const { body, tail } = split(phrase);
  const closed = CLOSED_BY.test(tail + following);
  return `${body}${closed ? continuation.replace(/,$/, '') : continuation}${tail}`;
}

export function fallbackContinuation(phrase: string): string {
  let hash = 0;
  for (const char of phraseKey(phrase)) hash = (hash * 31 + char.charCodeAt(0)) % 9973;
  return `, ${FALLBACK_ASIDES[hash % FALLBACK_ASIDES.length]},`;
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
