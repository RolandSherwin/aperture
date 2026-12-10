import { T3_PROTOCOL_HEADER, T3_PROTOCOL_VERSION } from "./t3Wire";

/** The slice of T3 Code's desktop bridge this frontend calls; the app supplies it at runtime. */
interface T3DesktopBridge {
  getLocalEnvironmentBootstraps(): ReadonlyArray<{
    readonly id: string;
    readonly httpBaseUrl: string | null;
    readonly wsBaseUrl?: string | null;
    readonly bootstrapToken?: string;
  }>;
  getLocalEnvironmentBearerToken(): Promise<string>;
}

export interface T3Environment {
  readonly httpBaseUrl: string;
  readonly wsBaseUrl: string;
  readonly token: string | null;
}

declare global {
  interface Window {
    desktopBridge?: T3DesktopBridge;
  }
}

/** The backend address comes from the desktop bridge; nothing is hard-coded or read from env. */
export async function resolveEnvironment(): Promise<T3Environment> {
  const bridge = window.desktopBridge;
  if (!bridge) {
    throw new Error("Open this frontend from T3 Code: View → Use Custom Frontend… (no desktop bridge here).");
  }
  const local = bridge.getLocalEnvironmentBootstraps().find((entry) => entry.httpBaseUrl);
  if (!local?.httpBaseUrl) throw new Error("T3 Code has no local backend running.");
  const token = await bridge.getLocalEnvironmentBearerToken().catch(() => local.bootstrapToken ?? null);
  const httpBaseUrl = local.httpBaseUrl.replace(/\/$/u, "");
  const wsBaseUrl = local.wsBaseUrl || httpBaseUrl.replace(/^http/u, "ws");
  return { httpBaseUrl, wsBaseUrl, token };
}

export async function getJson(environment: T3Environment, path: string, signal?: AbortSignal): Promise<unknown> {
  const response = await fetch(`${environment.httpBaseUrl}${path}`, {
    ...(signal ? { signal } : {}),
    headers: {
      [T3_PROTOCOL_HEADER]: T3_PROTOCOL_VERSION,
      ...(environment.token ? { authorization: `Bearer ${environment.token}` } : {}),
    },
  });
  if (!response.ok) throw new Error(`T3 Code answered ${response.status} for ${path}.`);
  return response.json();
}
