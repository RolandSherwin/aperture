import { useMessages } from "./i18n";
import { useSyncExternalStore } from "react";

import { useApertureHost } from "./ApertureHost";

import {
  APERTURE_RING_CONFIG_KEY,
  APERTURE_RING_CONFIG_V1_KEY,
  decodeApertureRingConfig,
  decodeApertureRingConfigV1,
  type ApertureRingConfig,
  DEFAULT_APERTURE_RING_CONFIG,
  migrateApertureRingConfigV1,
  resetAperturePetal,
  resolveAperturePetals,
  saveAperturePetalText,
} from "@aperture/core";
import type { ApertureStorage } from "@aperture/core";
import type { AperturePetalText } from "@aperture/core";

const APERTURE_UNDONE_KEY_PREFIX = "aperture:undone:v1:";
const APERTURE_PENDING_REVERTS_KEY_PREFIX = "aperture:pending-reverts:v1:";
const APERTURE_UNDONE_LIMIT = 200;
const APERTURE_PENDING_REVERTS_LIMIT = 20;

function decode<A>(decoder: (raw: unknown) => A | null, raw: string | null): A | null {
  if (raw === null) return null;
  try {
    return decoder(JSON.parse(raw));
  } catch {
    return null;
  }
}

/** Every read and write goes through the host's storage; nothing here knows the medium. */
function useStore(explicit?: ApertureStorage) {
  const { storage } = explicit ? { storage: explicit } : useApertureHost();
  const read = (key: string) => storage.get(key);
  const write = (key: string, value: unknown) => {
    try {
      storage.set(key, JSON.stringify(value));
    } catch (error) {
      console.warn(`[aperture] Could not save ${key}.`, error);
    }
  };
  const useValue = (key: string) => useSyncExternalStore(storage.subscribe, () => read(key), () => read(key));
  return { read, write, useValue };
}

const asStringList = (raw: unknown): string[] | null =>
  Array.isArray(raw) && raw.every((entry) => typeof entry === "string") ? raw : null;

function parseRingConfig(raw: string | null, rawV1: string | null): ApertureRingConfig {
  const v2 = decode(decodeApertureRingConfig, raw);
  if (v2) return v2;
  const v1 = decode(decodeApertureRingConfigV1, rawV1);
  return v1 ? migrateApertureRingConfigV1(v1) : DEFAULT_APERTURE_RING_CONFIG;
}

function useStoredRingConfig(): ApertureRingConfig {
  const { useValue } = useStore();
  const raw = useValue(APERTURE_RING_CONFIG_KEY);
  const rawV1 = useValue(APERTURE_RING_CONFIG_V1_KEY);
  return parseRingConfig(raw, rawV1);
}

export function useApertureRingConfig() {
  const m = useMessages();
  const { read, write } = useStore();
  const config = useStoredRingConfig();
  const readConfig = () =>
    parseRingConfig(read(APERTURE_RING_CONFIG_KEY), read(APERTURE_RING_CONFIG_V1_KEY));
  const update = (change: (current: ApertureRingConfig) => ApertureRingConfig) =>
    write(APERTURE_RING_CONFIG_KEY, change(readConfig()));
  return {
    config,
    petals: resolveAperturePetals(config, m),
    translate: m,
    update,
    replace: (next: ApertureRingConfig) => write(APERTURE_RING_CONFIG_KEY, next),
    save: (id: string, text: AperturePetalText) =>
      update((current) => saveAperturePetalText(current, id, text)),
    reset: (id: string) => update((current) => resetAperturePetal(current, id)),
    resetAll: () => write(APERTURE_RING_CONFIG_KEY, DEFAULT_APERTURE_RING_CONFIG),
  };
}

/** The chosen skin id, so the handle and edited turns can wear the same look as the ring. */
export function useApertureSkinId() {
  return useStoredRingConfig().skin;
}

export function useApertureShortcuts() {
  return useStoredRingConfig().shortcuts;
}

export function useApertureUndoneIds(threadKey: string, storage?: ApertureStorage) {
  const { read, write, useValue } = useStore(storage);
  const key = `${APERTURE_UNDONE_KEY_PREFIX}${threadKey}`;
  const ids = decode(asStringList, useValue(key)) ?? [];
  const current = () => decode(asStringList, read(key)) ?? [];
  return {
    undoneIds: new Set(ids),
    undo: (id: string) =>
      write(key, [...current().filter((entry) => entry !== id), id].slice(-APERTURE_UNDONE_LIMIT)),
    restore: (id: string) =>
      write(
        key,
        current().filter((entry) => entry !== id),
      ),
  };
}

export interface AperturePendingRevert {
  readonly id: string;
  readonly label: string;
  readonly excerpt: string;
}

const asPendingReverts = (raw: unknown): AperturePendingRevert[] | null =>
  Array.isArray(raw) &&
  raw.every(
    (entry) =>
      typeof entry === "object" &&
      entry !== null &&
      typeof entry.id === "string" &&
      typeof entry.label === "string" &&
      typeof entry.excerpt === "string",
  )
    ? raw
    : null;

const pendingRevertsKey = (threadKey: string) =>
  `${APERTURE_PENDING_REVERTS_KEY_PREFIX}${threadKey}`;

/** Undo is a note on the next ordinary message, so the agent stops treating the edit as active. */
export function createAperturePendingReverts(storage: ApertureStorage, threadKey: string) {
  const key = pendingRevertsKey(threadKey);
  const read = () => decode(asPendingReverts, storage.get(key)) ?? [];
  const write = (entries: ReadonlyArray<AperturePendingRevert>) =>
    storage.set(key, JSON.stringify(entries));
  return {
    record: (entry: AperturePendingRevert) =>
      write(
        [...read().filter((item) => item.id !== entry.id), entry].slice(
          -APERTURE_PENDING_REVERTS_LIMIT,
        ),
      ),
    forget: (id: string) => {
      const pending = read();
      if (pending.some((item) => item.id === id)) write(pending.filter((item) => item.id !== id));
    },
    take: (): ReadonlyArray<AperturePendingRevert> => {
      const pending = read();
      if (pending.length > 0) write([]);
      return pending;
    },
  };
}
