// How many times the backend's packs changed (installed, replaced, removed), per connector. Pack data and icons
// loaded under an older count may be out of date: the caches key by the count, and the hooks load again when it
// moves (a dev pack installed again after a change, docs/Architecture/MCP-server.md, Pack authoring).
import { useSyncExternalStore } from "react";
import { useConnector, type Connector } from "./connector";

export interface PacksRevision {
  current(): number;
  /** Hears every change, after the count moved; returns how to stop. */
  subscribe(listener: () => void): () => void;
}

const revisions = new WeakMap<Connector, PacksRevision>();

export function packsRevision(connector: Connector): PacksRevision {
  let revision = revisions.get(connector);
  if (revision) return revision;
  let count = 0;
  const listeners = new Set<() => void>();
  connector.on("packsChanged", () => {
    count += 1;
    for (const listener of listeners) listener();
  });
  revision = {
    current: () => count,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
  revisions.set(connector, revision);
  return revision;
}

/** The count, for an effect that loads pack data to depend on. */
export function usePacksRevision(): number {
  const revision = packsRevision(useConnector());
  return useSyncExternalStore(revision.subscribe, revision.current);
}
