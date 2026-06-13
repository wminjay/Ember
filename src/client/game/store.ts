import { create } from "zustand";
import type { LobbyView } from "../../shared/protocol";
import type { GameState } from "../../shared/types";

export type ConnectionStatus = "idle" | "connecting" | "connected" | "disconnected";

export interface Notice {
  id: number;
  text: string;
  kind: "info" | "error" | "win";
}

export interface ChatEntry {
  from: string;
  text: string;
  ts: number;
}

interface EmberStore {
  connection: ConnectionStatus;
  code: string | null;
  /** Your player id, from the server's welcome message. */
  you: string | null;
  lobby: LobbyView | null;
  /**
   * The replicated game state. Mutated in place by the shared engine;
   * `rev` bumps on every change, so components subscribe to `rev` to
   * re-render rather than relying on referential equality.
   */
  game: GameState | null;
  rev: number;
  seq: number;
  chat: ChatEntry[];
  notices: Notice[];
  selectedUnitId: string | null;
  selectedCityId: string | null;
  techOpen: boolean;

  select: (sel: { unitId?: string | null; cityId?: string | null }) => void;
  setTechOpen: (open: boolean) => void;
  addNotice: (text: string, kind?: Notice["kind"]) => void;
  dismissNotice: (id: number) => void;
}

let noticeId = 0;

export const useStore = create<EmberStore>((set) => ({
  connection: "idle",
  code: null,
  you: null,
  lobby: null,
  game: null,
  rev: 0,
  seq: 0,
  chat: [],
  notices: [],
  selectedUnitId: null,
  selectedCityId: null,
  techOpen: false,

  select: (sel) =>
    set((s) => ({
      selectedUnitId: sel.unitId !== undefined ? sel.unitId : sel.cityId ? null : s.selectedUnitId,
      selectedCityId: sel.cityId !== undefined ? sel.cityId : sel.unitId ? null : s.selectedCityId,
    })),
  setTechOpen: (open) => set({ techOpen: open }),

  addNotice: (text, kind = "info") => {
    const id = ++noticeId;
    set((s) => ({ notices: [...s.notices.slice(-4), { id, text, kind }] }));
    if (kind !== "win") {
      setTimeout(() => {
        set((s) => ({ notices: s.notices.filter((n) => n.id !== id) }));
      }, 5000);
    }
  },
  dismissNotice: (id) => set((s) => ({ notices: s.notices.filter((n) => n.id !== id) })),
}));

/** Subscribe to game state changes; returns the live (mutated-in-place) state. */
export function useGame(): GameState | null {
  useStore((s) => s.rev);
  return useStore((s) => s.game);
}
