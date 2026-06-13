// WebSocket client: connects to the GameRoom, replays accepted actions
// through the shared engine, and feeds the zustand store.

import { applyAction } from "../../shared/engine";
import { TECH_DEFS } from "../../shared/content";
import type { ClientMessage, ServerMessage } from "../../shared/protocol";
import type { GameAction, GameEvent, GameState } from "../../shared/types";
import { useStore } from "./store";

let socket: WebSocket | null = null;
let currentCode: string | null = null;
let currentName: string | null = null;
let reconnectDelay = 1000;
let closedByUs = false;

function tokenKey(code: string): string {
  return `ember-token-${code}`;
}

/**
 * Session tokens live in sessionStorage first (per-tab, so two tabs in one
 * browser can hold two seats and survive reloads independently) with a
 * localStorage fallback so a closed tab can still rejoin its seat later.
 */
function loadToken(code: string): string | null {
  return sessionStorage.getItem(tokenKey(code)) ?? localStorage.getItem(tokenKey(code));
}

function storeToken(code: string, token: string): void {
  sessionStorage.setItem(tokenKey(code), token);
  localStorage.setItem(tokenKey(code), token);
}

export function connectToGame(code: string, name: string): void {
  currentCode = code;
  currentName = name;
  closedByUs = false;
  openSocket();
}

export function leaveGame(): void {
  closedByUs = true;
  socket?.close();
  socket = null;
  useStore.setState({
    connection: "idle",
    code: null,
    you: null,
    lobby: null,
    game: null,
    seq: 0,
    chat: [],
    selectedUnitId: null,
    selectedCityId: null,
  });
}

function openSocket(): void {
  if (!currentCode || !currentName) return;
  const code = currentCode;
  useStore.setState({ connection: "connecting", code });

  const proto = location.protocol === "https:" ? "wss" : "ws";
  const params = new URLSearchParams({ name: currentName });
  const token = loadToken(code);
  if (token) params.set("token", token);

  const ws = new WebSocket(`${proto}://${location.host}/ws/${code}?${params}`);
  socket = ws;

  ws.onopen = () => {
    reconnectDelay = 1000;
    useStore.setState({ connection: "connected" });
  };

  ws.onmessage = (e) => {
    if (socket !== ws) return; // stale socket (e.g. StrictMode remount)
    let msg: ServerMessage;
    try {
      msg = JSON.parse(e.data as string) as ServerMessage;
    } catch {
      return;
    }
    handleMessage(msg);
  };

  ws.onclose = () => {
    if (socket !== ws) return;
    socket = null;
    if (closedByUs) return;
    useStore.setState({ connection: "disconnected" });
    setTimeout(() => {
      if (!closedByUs && !socket) openSocket();
    }, reconnectDelay);
    reconnectDelay = Math.min(reconnectDelay * 2, 10_000);
  };
}

export function send(msg: ClientMessage): void {
  if (socket?.readyState === WebSocket.OPEN) {
    socket.send(JSON.stringify(msg));
  }
}

export function sendAction(action: GameAction): void {
  send({ type: "action", action });
}

function handleMessage(msg: ServerMessage): void {
  const store = useStore;
  switch (msg.type) {
    case "welcome": {
      storeToken(msg.code, msg.sessionToken);
      store.setState({ you: msg.playerId });
      return;
    }
    case "lobbyUpdate": {
      store.setState({ lobby: msg.lobby });
      return;
    }
    case "fullState": {
      store.setState((s) => ({
        game: msg.state,
        seq: msg.seq,
        lobby: msg.lobby,
        rev: s.rev + 1,
      }));
      return;
    }
    case "applyAction": {
      const { game, seq } = store.getState();
      if (!game || msg.seq !== seq + 1) {
        send({ type: "requestState" });
        return;
      }
      const result = applyAction(game, msg.playerId, msg.action);
      if (!result.ok) {
        // Local replica diverged from the server; resync.
        send({ type: "requestState" });
        return;
      }
      announceEvents(game, result.events);
      pruneSelection(game);
      store.setState((s) => ({ seq: msg.seq, rev: s.rev + 1 }));
      return;
    }
    case "actionRejected": {
      store.getState().addNotice(msg.reason, "error");
      return;
    }
    case "chat": {
      store.setState((s) => ({
        chat: [...s.chat.slice(-99), { from: msg.from, text: msg.text, ts: msg.ts }],
      }));
      return;
    }
    case "error": {
      store.getState().addNotice(msg.message, "error");
      return;
    }
  }
}

function pruneSelection(game: GameState): void {
  const { selectedUnitId, selectedCityId, you } = useStore.getState();
  if (selectedUnitId && !game.units[selectedUnitId]) {
    useStore.setState({ selectedUnitId: null });
  }
  if (selectedCityId) {
    const city = game.cities[selectedCityId];
    if (!city || city.owner !== you) useStore.setState({ selectedCityId: null });
  }
}

function playerName(game: GameState, id: string): string {
  return game.players.find((p) => p.id === id)?.name ?? "???";
}

function announceEvents(game: GameState, events: GameEvent[]): void {
  const { you, addNotice } = useStore.getState();
  for (const ev of events) {
    switch (ev.type) {
      case "cityCaptured": {
        const city = game.cities[ev.cityId];
        addNotice(
          `${playerName(game, ev.byPlayer)} captured ${city?.name ?? "a city"} from ${playerName(game, ev.fromPlayer)}!`,
          ev.byPlayer === you ? "info" : "error",
        );
        break;
      }
      case "techCompleted": {
        if (ev.playerId === you) {
          addNotice(`Research complete: ${TECH_DEFS[ev.tech].name}`);
        }
        break;
      }
      case "productionCompleted": {
        const city = game.cities[ev.cityId];
        if (city?.owner === you) {
          const what =
            ev.item.kind === "unit" ? ev.item.unit : ev.item.building;
          addNotice(`${city.name} finished ${what}`);
        }
        break;
      }
      case "playerEliminated": {
        addNotice(`${playerName(game, ev.playerId)} has been eliminated!`, "error");
        break;
      }
      case "gameWon": {
        addNotice(`${playerName(game, ev.playerId)} wins the game!`, "win");
        break;
      }
      default:
        break;
    }
  }
}
