import type { HermesHost, PluginContext, PluginStorage } from "@hermes/plugin-sdk";
import type { ApertureCapabilities, ApertureStorage } from "@aperture/core";
import { type ApertureDomAdapter, createDomHostAdapter, mountAperture } from "@aperture/ui";
import { createElement } from "react";

import { createDrawerStore } from "./drawer";
import { DrawerPane } from "./DrawerPane";
import { createHermesRoutes } from "./routes";
import { installHermesTheme } from "./theme";
import { createHermesTranscript } from "./transcript";

/** The plugin's id: its `plugin:<id>` source, its storage prefix and its panes' namespace. */
export const HERMES_PLUGIN_ID = "aperture";
export const DRAWER_PANE = { id: "drawer", area: "panes", title: "Aperture", placement: "right" } as const;

/** Everything Hermes can do for Aperture: in-place edits, blind runs, side chats, a drawer, the thread's text. */
export const HERMES_CAPABILITIES: ApertureCapabilities = { inlineEdit: true, blindVerify: true, sideChat: true, drawer: true, contextRead: true };

/** Aperture's key store over the plugin's own storage, so the Ring config and undo history follow the plugin. */
function pluginApertureStorage(storage: PluginStorage): ApertureStorage {
  const listeners = new Set<() => void>();
  return {
    get: (key) => storage.get<string | null>(key, null),
    set: (key, value) => {
      storage.set(key, value);
      for (const listener of listeners) listener();
    },
    subscribe: (listener) => {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
  };
}

export type HermesApertureHost = Pick<HermesHost, "state" | "request" | "notify" | "revealPane">;
export type HermesApertureContext = Pick<PluginContext, "register" | "onEvent" | "storage">;

/**
 * Aperture inside Hermes Desktop: the overlay over the focused chat's
 * transcript, remounted per chat so the Queue and undo history stay per conversation, plus the
 * right-hand drawer pane. Hermes is reached only through `host` and `ctx`.
 */
export function startHermesAperture(deps: {
  readonly host: HermesApertureHost;
  readonly ctx: HermesApertureContext;
  readonly doc: Document;
  readonly newId?: () => string;
}): { readonly adapter: () => ApertureDomAdapter | null; readonly dispose: () => void } {
  const { host, ctx, doc } = deps;
  const storage = pluginApertureStorage(ctx.storage);
  const drawer = createDrawerStore(ctx.storage);
  const threadKey = () => `hermes:${host.state.focusedSessionId.get() ?? "draft"}`;
  const undoneIds = () => {
    try {
      const ids: unknown = JSON.parse(storage.get(`aperture:undone:v1:${threadKey()}`) ?? "[]");
      return new Set(Array.isArray(ids) ? ids.filter((id): id is string => typeof id === "string") : []);
    } catch {
      return new Set<string>();
    }
  };
  const removeTheme = installHermesTheme(doc);
  const transcript = createHermesTranscript(doc, undoneIds);
  const routes = createHermesRoutes({
    host,
    ctx,
    drawer,
    paneId: `${HERMES_PLUGIN_ID}:${DRAWER_PANE.id}`,
    threadContext: () => transcript.contextUpTo(null),
    newId: deps.newId ?? (() => crypto.randomUUID()),
  });
  const unregisterPane = ctx.register({
    id: DRAWER_PANE.id,
    area: DRAWER_PANE.area,
    title: DRAWER_PANE.title,
    data: { placement: DRAWER_PANE.placement },
    render: () => createElement(DrawerPane, { store: drawer }),
  });

  const base = createDomHostAdapter({ feed: transcript.feed, send: routes.send, storage, root: doc });
  const adapter: ApertureDomAdapter = {
    ...base,
    mountTurnOverlay: transcript.mountTurnOverlay,
    capabilities: () => HERMES_CAPABILITIES,
    runBlind: routes.runBlind,
    openSideChat: routes.openSideChat,
    openDrawer: routes.openDrawer,
    readContext: (turnId) => transcript.contextUpTo(turnId) || null,
  };

  let mounted: { readonly key: string; readonly dispose: () => void } | null = null;
  const remount = () => {
    const key = threadKey();
    if (mounted?.key === key) return;
    mounted?.dispose();
    transcript.refresh();
    mounted = { key, dispose: mountAperture(adapter, { threadKey: key, parent: doc.body }).dispose };
  };
  const stopFocus = host.state.focusedSessionId.subscribe(remount);
  // A turn's last chunk can land without a DOM change the observer reads as new; the end of a turn re-reads.
  const stopBusy = host.state.busy.subscribe((busy) => {
    if (!busy) transcript.refresh();
  });
  remount();

  return {
    adapter: () => (mounted ? adapter : null),
    dispose: () => {
      stopFocus();
      stopBusy();
      mounted?.dispose();
      mounted = null;
      unregisterPane();
      routes.dispose();
      transcript.dispose();
      removeTheme();
    },
  };
}
