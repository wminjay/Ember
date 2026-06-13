import { computeCityYields, getPlayer, hasTech } from "../../../shared/engine";
import {
  BUILDING_DEFS,
  UNIT_DEFS,
  growthThreshold,
} from "../../../shared/content";
import type { BuildingType, ProductionItem, UnitType } from "../../../shared/types";
import { useGame, useStore } from "../store";
import { sendAction } from "../ws";

const UNIT_ORDER: UnitType[] = [
  "scout", "warrior", "settler", "worker", "archer", "spearman", "swordsman", "catapult",
];
const BUILDING_ORDER: BuildingType[] = ["granary", "library", "barracks", "walls", "market"];

export function CityPanel() {
  const game = useGame();
  const you = useStore((s) => s.you);
  const cityId = useStore((s) => s.selectedCityId);
  if (!game || !you || !cityId) return null;
  const city = game.cities[cityId];
  if (!city || city.owner !== you) return null;

  const me = getPlayer(game, you)!;
  const yields = computeCityYields(game, city);
  const threshold = growthThreshold(city.population);

  const currentCost = city.production
    ? city.production.item.kind === "unit"
      ? UNIT_DEFS[city.production.item.unit].cost
      : BUILDING_DEFS[city.production.item.building].cost
    : 0;
  const currentLabel = city.production
    ? city.production.item.kind === "unit"
      ? UNIT_DEFS[city.production.item.unit].name
      : BUILDING_DEFS[city.production.item.building].name
    : null;

  const turnsFor = (cost: number, progress: number) =>
    yields.production > 0 ? Math.ceil((cost - progress) / yields.production) : Infinity;

  const choose = (item: ProductionItem) =>
    sendAction({ type: "setProduction", cityId: city.id, item });

  return (
    <div className="side-panel city-panel">
      <h3>
        {city.capital ? "★ " : ""}
        {city.name}
      </h3>
      <div className="stat-row">
        <span>Pop {city.population}</span>
        <span>🍞 {yields.food >= 0 ? "+" : ""}{yields.food}</span>
        <span>⚒ {yields.production}</span>
        <span>🧪 {yields.science}</span>
        {city.hp < 100 && <span>🛡 {city.hp}/100</span>}
      </div>
      <div className="hint">
        Growth: {city.foodStored}/{threshold} food
      </div>

      <h4>
        Production
        {currentLabel && (
          <span className="hint">
            {" "}
            — {currentLabel} ({city.production!.progress}/{currentCost},{" "}
            {turnsFor(currentCost, city.production!.progress)}t)
          </span>
        )}
      </h4>
      <div className="production-list">
        {UNIT_ORDER.map((u) => {
          const def = UNIT_DEFS[u];
          if (def.requiresTech && !hasTech(me, def.requiresTech)) return null;
          const active = city.production?.item.kind === "unit" && city.production.item.unit === u;
          return (
            <button
              key={u}
              className={active ? "active" : ""}
              onClick={() => choose({ kind: "unit", unit: u })}
            >
              {def.name} <span className="cost">{def.cost}⚒ · {turnsFor(def.cost, city.production?.progress ?? 0)}t</span>
            </button>
          );
        })}
        {BUILDING_ORDER.map((b) => {
          const def = BUILDING_DEFS[b];
          if (!hasTech(me, def.requiresTech) || city.buildings.includes(b)) return null;
          const active =
            city.production?.item.kind === "building" && city.production.item.building === b;
          return (
            <button
              key={b}
              className={active ? "active" : ""}
              onClick={() => choose({ kind: "building", building: b })}
            >
              {def.name} <span className="cost">{def.cost}⚒ · {def.description}</span>
            </button>
          );
        })}
      </div>

      {city.buildings.length > 0 && (
        <div className="hint">Built: {city.buildings.map((b) => BUILDING_DEFS[b].name).join(", ")}</div>
      )}
    </div>
  );
}
