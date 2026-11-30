import type { SpanNode } from '../core/types.ts';

export function sentenceAt(text: string, index: number): string {
  let offset = 0;
  for (const sentence of text.match(/[^.!?]*[.!?]+\s*|[^.!?]+$/g) ?? [text]) {
    if (index < offset + sentence.length) return sentence.trim();
    offset += sentence.length;
  }
  return text.trim();
}

export function fallbackExpansion(span: SpanNode, phrase: string, start: number): string {
  return `${phrase} is unpacked in place, read against "${span.title}": ${sentenceAt(span.text, start)}`;
}

export function fallbackRipple(target: SpanNode, cause: SpanNode, steeringLabel: string): string {
  return `${target.text} Under ${steeringLabel}, ${target.title} is re-derived from ${cause.title}.`;
}
