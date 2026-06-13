// WebSocket message types shared between client and GameRoom Durable Object.

import type { GameAction, GameState } from "./types";

export const MAX_PLAYERS = 8;

export type GamePhase = "lobby" | "playing" | "finished";

export interface LobbyPlayerView {
  id: string;
  name: string;
  color: number;
  ready: boolean;
  connected: boolean;
  isHost: boolean;
}

export interface LobbyView {
  code: string;
  phase: GamePhase;
  players: LobbyPlayerView[];
}

export type ClientMessage =
  | { type: "setReady"; ready: boolean }
  | { type: "start" }
  | { type: "action"; action: GameAction }
  | { type: "forceEndTurn" }
  | { type: "chat"; text: string }
  | { type: "requestState" };

export type ServerMessage =
  | { type: "welcome"; playerId: string; sessionToken: string; code: string }
  | { type: "lobbyUpdate"; lobby: LobbyView }
  | { type: "fullState"; seq: number; state: GameState; lobby: LobbyView }
  /** An action accepted by the server; every client applies it via the shared engine. */
  | { type: "applyAction"; seq: number; playerId: string; action: GameAction }
  | { type: "actionRejected"; reason: string }
  | { type: "chat"; from: string; text: string; ts: number }
  | { type: "error"; message: string };

/** Response shape for POST /api/games and GET /api/games/:code. */
export interface GameInfoResponse {
  code: string;
  phase: GamePhase;
  playerCount: number;
  maxPlayers: number;
}
