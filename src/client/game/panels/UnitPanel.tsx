import { hasTech, tileAt, getPlayer } from "../../../shared/engine";
import { IMPROVEMENT_DEFS, UNIT_DEFS, isCivilian } from "../../../shared/content";
import type { Improvement } from "../../../shared/types";
import { useGame, useStore } from "../store";
import { sendAction } from "../ws";

export function UnitPanel() {
  const game = useGame();
  const you = useStore((s) => s.you);
  const unitId = useStore((s) => s.selectedUnitId);
  if (!game || !you || !unitId) return null;
  const unit = game.units[unitId];
  if (!unit || unit.owner !== you) return null;

  const def = UNIT_DEFS[unit.type];
  const me = getPlayer(game, you)!;
  const tile = tileAt(game, unit);

  const improvementButton = (imp: Improvement) => {
    const idef = IMPROVEMENT_DEFS[imp];
    if (!hasTech(me, idef.requiresTech)) return null;
    const valid = idef.validTerrain.includes(tile.terrain) && tile.improvement !== imp;
    return (
      <button
        key={imp}
        disabled={!valid || unit.moves <= 0 || unit.building?.improvement === imp}
        onClick={() => sendAction({ type: "buildImprovement", unitId: unit.id, improvement: imp })}
      >
        Build {idef.name.toLowerCase()} ({idef.buildTurns}t)
      </button>
    );
  };

  return (
    <div className="side-panel unit-panel">
      <h3>{def.name}</h3>
      <div className="stat-row">
        <span>HP {unit.hp}/100</span>
        <span>Moves {unit.moves}/{def.moves}</span>
        {def.strength > 0 && <span>⚔ {def.strength}</span>}
        {def.ranged && <span>🏹 {def.ranged.strength} (range {def.ranged.range})</span>}
      </div>
      {unit.building && (
        <div className="hint">
          Building {IMPROVEMENT_DEFS[unit.building.improvement].name.toLowerCase()} — {unit.building.turnsLeft} turns left
        </div>
      )}
      <div className="button-column">
        {unit.type === "settler" && (
          <button
            className="primary"
            disabled={unit.moves <= 0}
            onClick={() => sendAction({ type: "foundCity", unitId: unit.id })}
          >
            Found city
          </button>
        )}
        {unit.type === "worker" && (
          <>
            {improvementButton("farm")}
            {improvementButton("mine")}
            {improvementButton("road")}
          </>
        )}
        <button className="ghost" onClick={() => sendAction({ type: "disbandUnit", unitId: unit.id })}>
          Disband
        </button>
      </div>
      {!isCivilian(unit.type) && unit.moves > 0 && (
        <div className="hint">Click a highlighted tile to move; red outline = attack.</div>
      )}
    </div>
  );
}
