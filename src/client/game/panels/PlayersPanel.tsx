import { useGame, useStore } from "../store";

export function PlayersPanel() {
  const game = useGame();
  const you = useStore((s) => s.you);
  const lobby = useStore((s) => s.lobby);
  if (!game) return null;

  const connected = new Set(
    lobby?.players.filter((p) => p.connected).map((p) => p.id) ?? [],
  );

  return (
    <div className="players-panel">
      {game.players.map((p) => (
        <div key={p.id} className={`player-row ${p.alive ? "" : "dead"}`}>
          <span
            className="swatch"
            style={{ background: `#${p.color.toString(16).padStart(6, "0")}` }}
          />
          <span className="player-name">
            {p.name}
            {p.id === you ? " (you)" : ""}
          </span>
          {!p.alive ? (
            <span className="badge">☠️</span>
          ) : p.endedTurn ? (
            <span className="badge ready">✓</span>
          ) : null}
          {p.alive && !connected.has(p.id) && <span className="badge offline-badge">zzz</span>}
        </div>
      ))}
    </div>
  );
}
