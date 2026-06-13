import { computeCityYields } from "../../../shared/engine";
import { TECH_DEFS } from "../../../shared/content";
import { useGame, useStore } from "../store";
import { send, sendAction } from "../ws";

export function yourSciencePerTurn(): number {
  const { game, you } = useStore.getState();
  if (!game || !you) return 0;
  let science = 0;
  for (const id of Object.keys(game.cities)) {
    const city = game.cities[id];
    if (city.owner === you) science += computeCityYields(game, city).science;
  }
  return science;
}

export function TopBar() {
  const game = useGame();
  const you = useStore((s) => s.you);
  const lobby = useStore((s) => s.lobby);
  const setTechOpen = useStore((s) => s.setTechOpen);
  if (!game || !you) return null;

  const me = game.players.find((p) => p.id === you);
  if (!me) return null;
  const science = yourSciencePerTurn();
  const researching = me.researching;
  const researchLabel = researching
    ? `${TECH_DEFS[researching].name} (${me.researchProgress[researching] ?? 0}/${TECH_DEFS[researching].cost})`
    : "Choose research!";

  const aliveCount = game.players.filter((p) => p.alive).length;
  const endedCount = game.players.filter((p) => p.alive && p.endedTurn).length;
  const isHost = lobby?.players.find((p) => p.id === you)?.isHost ?? false;

  return (
    <div className="top-bar">
      <span className="turn-label">Turn {game.turn}</span>
      <span className="science-label">🧪 {science}/turn</span>
      <button
        className={`research-button ${!researching ? "attention" : ""}`}
        onClick={() => setTechOpen(true)}
      >
        {researchLabel}
      </button>
      <span className="spacer" />
      {me.alive ? (
        <>
          <span className="ended-count">
            {endedCount}/{aliveCount} done
          </span>
          {isHost && endedCount < aliveCount && me.endedTurn && (
            <button className="ghost" onClick={() => send({ type: "forceEndTurn" })}>
              Force end turn
            </button>
          )}
          <button
            className="primary end-turn"
            disabled={me.endedTurn}
            onClick={() => sendAction({ type: "endTurn" })}
          >
            {me.endedTurn ? "Waiting…" : "End turn"}
          </button>
        </>
      ) : (
        <span className="eliminated-label">Eliminated — spectating</span>
      )}
    </div>
  );
}
