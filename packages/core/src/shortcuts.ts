const MODIFIERS = ["Control", "Alt", "Shift", "Meta"] as const;
type Modifier = (typeof MODIFIERS)[number];

export interface ShortcutEventLike {
  readonly key: string;
  readonly code: string;
  readonly ctrlKey: boolean;
  readonly altKey: boolean;
  readonly shiftKey: boolean;
  readonly metaKey: boolean;
}

const isModifier = (key: string): key is Modifier => (MODIFIERS as readonly string[]).includes(key);

function baseKey(event: ShortcutEventLike): string {
  const letter = /^Key([A-Z])$/u.exec(event.code)?.[1];
  if (letter) return letter.toLowerCase();
  const digit = /^Digit(\d)$/u.exec(event.code)?.[1];
  if (digit) return digit;
  return event.key.length === 1 ? event.key.toLowerCase() : event.key;
}

export function shortcutFromEvent(event: ShortcutEventLike): string {
  const key = baseKey(event);
  const held: Record<Modifier, boolean> = {
    Control: event.ctrlKey,
    Alt: event.altKey,
    Shift: event.shiftKey,
    Meta: event.metaKey,
  };
  const modifiers = MODIFIERS.filter((modifier) => held[modifier] && modifier !== key);
  return [...modifiers, key].join("+");
}

export function normalizeShortcut(binding: string): string | null {
  const parts = binding
    .split("+")
    .map((part) => part.trim())
    .filter(Boolean);
  const key = parts.at(-1);
  if (!key) return null;
  const modifiers = parts
    .slice(0, -1)
    .map(
      (part) => MODIFIERS.find((modifier) => modifier.toLowerCase() === part.toLowerCase()) ?? part,
    );
  if (!modifiers.every(isModifier)) return null;
  const normalizedKey = key.length === 1 ? key.toLowerCase() : key;
  const ordered = MODIFIERS.filter((modifier) => modifiers.includes(modifier));
  return [...ordered, normalizedKey].join("+");
}

export function matchesShortcut(event: ShortcutEventLike, binding: string | undefined): boolean {
  if (!binding) return false;
  return normalizeShortcut(binding) === shortcutFromEvent(event);
}

export const isSingleKeyShortcut = (binding: string) => /^[a-z0-9]$/u.test(binding);
