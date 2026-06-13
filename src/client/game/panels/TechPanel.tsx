import { getPlayer, hasTech } from "../../../shared/engine";
import { TECH_DEFS } from "../../../shared/content";
import type { TechId } from "../../../shared/types";
import { useGame, useStore } from "../store";
import { sendAction } from "../ws";
import { yourSciencePerTurn } from "./TopBar";

const TECH_ORDER = (Object.keys(TECH_DEFS) as TechId[]).sort(
  (a, b) => TECH_DEFS[a].cost - TECH_DEFS[b].cost,
);

export function TechPanel() {
  const game = useGame();
  const you = useStore((s) => s.you);
  const setTechOpen = useStore((s) => s.setTechOpen);
  if (!game || !you) return null;
  const me = getPlayer(game, you)!;
  const science = yourSciencePerTurn();

  return (
    <div className="modal-overlay" onClick={() => setTechOpen(false)}>
      <div className="modal tech-modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h3>Research — 🧪 {science}/turn</h3>
          <button className="ghost" onClick={() => setTechOpen(false)}>
            ✕
          </button>
        </div>
        <div className="tech-grid">
          {TECH_ORDER.map((id) => {
            const def = TECH_DEFS[id];
            const owned = hasTech(me, id);
            const available = !owned && def.requires.every((t) => hasTech(me, t));
            const researching = me.researching === id;
            const progress = me.researchProgress[id] ?? 0;
            const turns =
              available && science > 0 ? Math.ceil((def.cost - progress) / science) : null;
            const cls = owned
              ? "owned"
              : researching
                ? "researching"
                : available
                  ? "available"
                  : "locked";
            return (
              <button
                key={id}
                className={`tech-card ${cls}`}
                disabled={!available || researching}
                onClick={() => {
                  sendAction({ type: "setResearch", tech: id });
                  setTechOpen(false);
                }}
              >
                <strong>{def.name}</strong>
                <span className="unlocks">{def.unlocks}</span>
                <span className="cost">
                  {owned
                    ? "✓ researched"
                    : researching
                      ? `researching… ${progress}/${def.cost}`
                      : def.requires.some((t) => !hasTech(me, t))
                        ? `needs ${def.requires
                            .filter((t) => !hasTech(me, t))
                            .map((t) => TECH_DEFS[t].name)
                            .join(", ")}`
                        : turns !== null
                          ? `${def.cost}🧪 · ${turns}t`
                          : `${def.cost}🧪`}
                </span>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
