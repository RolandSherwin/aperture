import { createContext, type ReactNode, use } from "react";

import type { ApertureStorage } from "@aperture/core";
import type { ApertureHostComponents } from "./types";

export interface ApertureHostContextValue {
  readonly components: ApertureHostComponents;
  readonly storage: ApertureStorage;
}

const ApertureHostContext = createContext<ApertureHostContextValue | null>(null);

export function ApertureHostProvider({
  host,
  children,
}: {
  host: ApertureHostContextValue;
  children: ReactNode;
}) {
  return <ApertureHostContext value={host}>{children}</ApertureHostContext>;
}

export function useApertureHost(): ApertureHostContextValue {
  const host = use(ApertureHostContext);
  if (!host) throw new Error("Aperture components must render inside an ApertureHostProvider.");
  return host;
}
