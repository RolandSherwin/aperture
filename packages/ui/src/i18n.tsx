import type { ReactNode } from "react";

/**
 * English-only message helpers with the call shapes the Aperture components were written against:
 * gt`Hello ${{ name }}`, gt({ context })`Hello`, plural(), part`…`, msg`…` and <T>/<Var>.
 * A host that localizes can replace these by passing its own strings through the components.
 */
type Slot = unknown;
export type Msg = string;

const slotText = (slot: Slot): string => {
  if (slot !== null && typeof slot === "object" && !Array.isArray(slot)) {
    const [first] = Object.values(slot as Record<string, unknown>);
    return String(first ?? "");
  }
  return String(slot ?? "");
};

const fromTemplate = (strings: TemplateStringsArray, slots: ReadonlyArray<Slot>): string =>
  strings.reduce((out, chunk, index) => out + chunk + (index < slots.length ? slotText(slots[index]) : ""), "");

interface MessageTag {
  (strings: TemplateStringsArray, ...slots: Slot[]): string;
  (options: { readonly context?: string }): (strings: TemplateStringsArray, ...slots: Slot[]) => string;
  (text: string): string;
}

const tag = ((first: TemplateStringsArray | { context?: string } | string, ...slots: Slot[]) => {
  if (typeof first === "string") return first;
  if (Array.isArray(first) && "raw" in first) return fromTemplate(first as unknown as TemplateStringsArray, slots);
  return (strings: TemplateStringsArray, ...rest: Slot[]) => fromTemplate(strings, rest);
}) as MessageTag;

export const msg: MessageTag = tag;
export const part: MessageTag = tag;
export const useGT = (): MessageTag => tag;
export const useMessages = () => (message: string | Msg): string => message;

export function plural(
  { count }: { readonly count: number },
  forms: { readonly one: string; readonly other: string },
): string {
  return count === 1 ? forms.one : forms.other;
}

export const T = ({ children }: { children?: ReactNode }) => <>{children}</>;
export const Var = ({ children }: { children?: ReactNode }) => <>{children}</>;
