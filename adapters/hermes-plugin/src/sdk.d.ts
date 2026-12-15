// The slice of `@hermes/plugin-sdk` this plugin uses, for the typecheck only: Hermes Desktop's
// plugin loader supplies the real module at runtime. Shapes follow the SDK's own sources
// (`apps/desktop/src/sdk/index.ts` and `apps/desktop/src/contrib/plugin.ts` in hermes-agent).
declare module "@hermes/plugin-sdk" {
  import type { ReactNode } from "react";

  /** One frame of the gateway stream: `message.delta`, `message.complete`, session lifecycle, …. */
  export interface GatewayEvent {
    readonly type: string;
    readonly payload?: unknown;
    readonly session_id?: string;
  }

  export interface ReadableAtom<T> {
    get(): T;
    /** Calls back with the value now and on every change; returns a disposer. */
    subscribe(listener: (value: T) => void): () => void;
  }

  export interface PluginContribution {
    readonly id: string;
    readonly area: string;
    readonly title?: string;
    readonly order?: number;
    readonly data?: unknown;
    readonly render?: () => ReactNode;
  }

  /** Namespaced JSON persistence; keys live under the plugin's own prefix. */
  export interface PluginStorage {
    get<T>(key: string, fallback: T): T;
    set(key: string, value: unknown): void;
    remove(key: string): void;
  }

  export interface PluginContext {
    /** The resolved source tag, `plugin:<id>`. */
    readonly source: string;
    register(contribution: PluginContribution): () => void;
    onDispose(dispose: () => void): void;
    onEvent(type: string, listener: (event: GatewayEvent) => void): () => void;
    readonly storage: PluginStorage;
  }

  export interface HermesPlugin {
    readonly id: string;
    readonly name?: string;
    readonly description?: string;
    register(ctx: PluginContext): void;
  }

  export interface HermesHost {
    readonly state: {
      /** Runtime id of the focused chat session; null on a fresh draft. */
      readonly focusedSessionId: ReadableAtom<string | null>;
      /** True while the focused chat works after a send, stream included. */
      readonly busy: ReadableAtom<boolean>;
    };
    /** Gateway JSON-RPC. */
    request<T>(method: string, params?: Record<string, unknown>, timeoutMs?: number): Promise<T>;
    /** Fronts a contributed pane; its id is `<pluginId>:<paneId>`. Older desktops lack it. */
    readonly revealPane?: (paneId: string) => void;
    notify(input: { kind: "error" | "info" | "success" | "warning"; message: string }): string;
  }

  export const host: HermesHost;
}
