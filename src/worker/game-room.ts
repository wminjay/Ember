import { DurableObject } from "cloudflare:workers";
import {
  MAX_PLAYERS,
  type ClientMessage,
  type GameInfoResponse,
  type GamePhase,
  type LobbyView,
  type ServerMessage,
} from "../shared/protocol";
import type { GameState } from "../shared/types";
import { applyAction, createGame } from "../shared/engine";

const PLAYER_COLORS = [
  0xe74c3c, 0x3498db, 0x2ecc71, 0xf1c40f, 0x9b59b6, 0xe67e22, 0x1abc9c, 0xfd79a8,
];

interface RoomPlayer {
  id: string;
  name: string;
  color: number;
  ready: boolean;
  sessionToken: string;
}

interface RoomState {
  code: string;
  phase: GamePhase;
  hostId: string | null;
  players: RoomPlayer[];
  /** Sequence number of the last state-mutating broadcast. */
  seq: number;
}

interface SocketAttachment {
  playerId: string;
}

export class GameRoom extends DurableObject<Env> {
  private room: RoomState | null = null;
  private game: GameState | null = null;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    ctx.blockConcurrencyWhile(async () => {
      this.room = (await ctx.storage.get<RoomState>("room")) ?? null;
      this.game = (await ctx.storage.get<GameState>("game")) ?? null;
    });
  }

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);

    if (request.method === "POST" && url.pathname === "/create") {
      if (this.room) {
        return Response.json({ error: "Code collision" }, { status: 409 });
      }
      const { code } = (await request.json()) as { code: string };
      this.room = { code, phase: "lobby", hostId: null, players: [], seq: 0 };
      await this.saveRoom();
      return Response.json(this.gameInfo());
    }

    if (request.method === "GET" && url.pathname === "/info") {
      if (!this.room) return Response.json({ error: "Game not found" }, { status: 404 });
      return Response.json(this.gameInfo());
    }

    if (request.headers.get("Upgrade") === "websocket") {
      return this.handleConnect(url);
    }

    return Response.json({ error: "Not found" }, { status: 404 });
  }

  private handleConnect(url: URL): Response {
    if (!this.room) {
      return Response.json({ error: "Game not found" }, { status: 404 });
    }

    const token = url.searchParams.get("token") ?? "";
    const name = (url.searchParams.get("name") ?? "").trim().slice(0, 20);

    let player = this.room.players.find((p) => p.sessionToken === token);

    if (!player && this.room.phase === "lobby" && name) {
      // Reclaim an abandoned lobby seat with the same name (e.g. a refresh
      // whose old socket never delivered a close event in time).
      const connectedIds = new Set(
        this.ctx
          .getWebSockets()
          .map((ws) => (ws.deserializeAttachment() as SocketAttachment | null)?.playerId),
      );
      const abandoned = this.room.players.find((p) => p.name === name && !connectedIds.has(p.id));
      if (abandoned) {
        abandoned.sessionToken = crypto.randomUUID();
        player = abandoned;
        void this.saveRoom();
      }
    }

    if (!player) {
      if (this.room.phase !== "lobby") {
        return Response.json({ error: "Game already started" }, { status: 403 });
      }
      if (this.room.players.length >= MAX_PLAYERS) {
        return Response.json({ error: "Game is full" }, { status: 403 });
      }
      if (!name) {
        return Response.json({ error: "Name required" }, { status: 400 });
      }
      const usedColors = new Set(this.room.players.map((p) => p.color));
      player = {
        id: crypto.randomUUID().slice(0, 8),
        name,
        color: PLAYER_COLORS.find((c) => !usedColors.has(c)) ?? PLAYER_COLORS[0],
        ready: false,
        sessionToken: crypto.randomUUID(),
      };
      this.room.players.push(player);
      this.room.hostId ??= player.id;
      void this.saveRoom();
    }

    const pair = new WebSocketPair();
    const [client, server] = [pair[0], pair[1]];
    this.ctx.acceptWebSocket(server);
    server.serializeAttachment({ playerId: player.id } satisfies SocketAttachment);

    this.send(server, {
      type: "welcome",
      playerId: player.id,
      sessionToken: player.sessionToken,
      code: this.room.code,
    });
    if (this.game) {
      this.send(server, {
        type: "fullState",
        seq: this.room.seq,
        state: this.game,
        lobby: this.lobbyView(),
      });
    }
    this.broadcast({ type: "lobbyUpdate", lobby: this.lobbyView() });

    return new Response(null, { status: 101, webSocket: client });
  }

  async webSocketMessage(ws: WebSocket, message: ArrayBuffer | string): Promise<void> {
    if (typeof message !== "string" || !this.room) return;
    const { playerId } = ws.deserializeAttachment() as SocketAttachment;
    const player = this.room.players.find((p) => p.id === playerId);
    if (!player) return;

    let msg: ClientMessage;
    try {
      msg = JSON.parse(message) as ClientMessage;
    } catch {
      return;
    }

    switch (msg.type) {
      case "setReady": {
        if (this.room.phase !== "lobby") return;
        player.ready = msg.ready;
        await this.saveRoom();
        this.broadcast({ type: "lobbyUpdate", lobby: this.lobbyView() });
        return;
      }

      case "start": {
        if (this.room.phase !== "lobby" || playerId !== this.room.hostId) return;
        const hostId = this.room.hostId;
        const others = this.room.players.filter((p) => p.id !== hostId);
        if (this.room.players.length < 2) {
          this.send(ws, { type: "error", message: "Need at least 2 players to start" });
          return;
        }
        if (!others.every((p) => p.ready)) {
          this.send(ws, { type: "error", message: "All players must be ready" });
          return;
        }
        this.room.phase = "playing";
        this.game = createGame(
          this.room.players.map((p) => ({ id: p.id, name: p.name, color: p.color })),
          Math.floor(Math.random() * 2 ** 31),
        );
        this.room.seq = 0;
        await this.saveRoom();
        await this.saveGame();
        const lobby = this.lobbyView();
        for (const socket of this.ctx.getWebSockets()) {
          this.send(socket, { type: "fullState", seq: this.room.seq, state: this.game, lobby });
        }
        return;
      }

      case "action": {
        if (this.room.phase !== "playing" || !this.game) return;
        const result = applyAction(this.game, playerId, msg.action);
        if (!result.ok) {
          this.send(ws, { type: "actionRejected", reason: result.error });
          return;
        }
        this.room.seq++;
        if (this.game.winner !== null) this.room.phase = "finished";
        await this.saveRoom();
        await this.saveGame();
        this.broadcast({
          type: "applyAction",
          seq: this.room.seq,
          playerId,
          action: msg.action,
        });
        return;
      }

      case "forceEndTurn": {
        if (this.room.phase !== "playing" || !this.game || playerId !== this.room.hostId) return;
        // End the turn on behalf of every player who hasn't yet; clients
        // replay each endTurn through the shared engine like any action.
        for (const p of [...this.game.players]) {
          if (!p.alive || p.endedTurn) continue;
          const result = applyAction(this.game, p.id, { type: "endTurn" });
          if (!result.ok) continue;
          this.room.seq++;
          this.broadcast({
            type: "applyAction",
            seq: this.room.seq,
            playerId: p.id,
            action: { type: "endTurn" },
          });
        }
        if (this.game.winner !== null) this.room.phase = "finished";
        await this.saveRoom();
        await this.saveGame();
        return;
      }

      case "chat": {
        const text = msg.text.trim().slice(0, 300);
        if (!text) return;
        this.broadcast({ type: "chat", from: player.name, text, ts: Date.now() });
        return;
      }

      case "requestState": {
        if (this.game) {
          this.send(ws, {
            type: "fullState",
            seq: this.room.seq,
            state: this.game,
            lobby: this.lobbyView(),
          });
        } else {
          this.send(ws, { type: "lobbyUpdate", lobby: this.lobbyView() });
        }
        return;
      }
    }
  }

  async webSocketClose(ws: WebSocket): Promise<void> {
    await this.handleDisconnect(ws);
  }

  async webSocketError(ws: WebSocket): Promise<void> {
    await this.handleDisconnect(ws);
  }

  /**
   * In the lobby, a disconnected player leaves the room entirely (they can
   * rejoin by code). Once the game starts, players stay in the game and can
   * reconnect with their session token.
   */
  private async handleDisconnect(ws: WebSocket): Promise<void> {
    if (!this.room) return;
    if (this.room.phase === "lobby") {
      const playerId = (ws.deserializeAttachment() as SocketAttachment | null)?.playerId;
      const stillConnected = this.ctx
        .getWebSockets()
        .some(
          (s) =>
            s !== ws && (s.deserializeAttachment() as SocketAttachment | null)?.playerId === playerId,
        );
      if (playerId && !stillConnected) {
        this.room.players = this.room.players.filter((p) => p.id !== playerId);
        if (this.room.hostId === playerId) {
          this.room.hostId = this.room.players[0]?.id ?? null;
        }
        await this.saveRoom();
      }
    }
    this.broadcast({ type: "lobbyUpdate", lobby: this.lobbyView() });
  }

  private gameInfo(): GameInfoResponse {
    const room = this.room!;
    return {
      code: room.code,
      phase: room.phase,
      playerCount: room.players.length,
      maxPlayers: MAX_PLAYERS,
    };
  }

  private lobbyView(): LobbyView {
    const room = this.room!;
    const connected = new Set(
      this.ctx
        .getWebSockets()
        .map((ws) => (ws.deserializeAttachment() as SocketAttachment | null)?.playerId),
    );
    return {
      code: room.code,
      phase: room.phase,
      players: room.players.map((p) => ({
        id: p.id,
        name: p.name,
        color: p.color,
        ready: p.ready,
        connected: connected.has(p.id),
        isHost: p.id === room.hostId,
      })),
    };
  }

  private send(ws: WebSocket, msg: ServerMessage): void {
    try {
      ws.send(JSON.stringify(msg));
    } catch {
      // Socket already closed; close events handle presence updates.
    }
  }

  private broadcast(msg: ServerMessage): void {
    const data = JSON.stringify(msg);
    for (const ws of this.ctx.getWebSockets()) {
      try {
        ws.send(data);
      } catch {
        // Ignore sockets that closed mid-broadcast.
      }
    }
  }

  private saveRoom(): Promise<void> {
    return this.ctx.storage.put("room", this.room);
  }

  private saveGame(): Promise<void> {
    return this.ctx.storage.put("game", this.game);
  }
}
