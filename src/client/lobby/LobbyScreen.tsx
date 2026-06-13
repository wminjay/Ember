import { useState } from "react";
import { useStore } from "../game/store";
import { send } from "../game/ws";
import { ChatBox } from "../game/panels/ChatBox";

function colorHex(c: number): string {
  return `#${c.toString(16).padStart(6, "0")}`;
}

export function LobbyScreen() {
  const lobby = useStore((s) => s.lobby)!;
  const you = useStore((s) => s.you);
  const notices = useStore((s) => s.notices);
  const [copied, setCopied] = useState(false);

  const me = lobby.players.find((p) => p.id === you);
  const isHost = me?.isHost ?? false;
  const others = lobby.players.filter((p) => !p.isHost);
  const canStart = lobby.players.length >= 2 && others.every((p) => p.ready);

  const copyCode = async () => {
    try {
      await navigator.clipboard.writeText(lobby.code);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      // Clipboard unavailable; the code is visible to copy by hand.
    }
  };

  return (
    <div className="centered-page">
      <div className="lobby-card">
        <h2>Game lobby</h2>
        <div className="invite-row">
          <span>Invite code:</span>
          <code className="invite-code">{lobby.code}</code>
          <button onClick={copyCode}>{copied ? "Copied!" : "Copy"}</button>
        </div>

        <ul className="player-list">
          {lobby.players.map((p) => (
            <li key={p.id} className={p.connected ? "" : "offline"}>
              <span className="swatch" style={{ background: colorHex(p.color) }} />
              <span className="player-name">
                {p.name}
                {p.id === you ? " (you)" : ""}
              </span>
              {p.isHost ? (
                <span className="badge">host</span>
              ) : (
                <span className={`badge ${p.ready ? "ready" : ""}`}>
                  {p.ready ? "ready" : "not ready"}
                </span>
              )}
              {!p.connected && <span className="badge offline-badge">offline</span>}
            </li>
          ))}
        </ul>

        {isHost ? (
          <button
            className="primary"
            disabled={!canStart}
            onClick={() => send({ type: "start" })}
          >
            {lobby.players.length < 2
              ? "Waiting for players…"
              : canStart
                ? "Start game"
                : "Waiting for everyone to be ready…"}
          </button>
        ) : (
          <button
            className="primary"
            onClick={() => send({ type: "setReady", ready: !me?.ready })}
          >
            {me?.ready ? "Not ready" : "Ready up"}
          </button>
        )}

        {notices.map((n) => (
          <div key={n.id} className={`notice ${n.kind}`}>
            {n.text}
          </div>
        ))}

        <ChatBox compact={false} />
      </div>
    </div>
  );
}
