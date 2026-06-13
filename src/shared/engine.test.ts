import { describe, expect, it } from "vitest";
import { hexDistance, neighbors, tilesInRange } from "./hex";
import { generateMap } from "./mapgen";
import { TERRAIN_DEFS, UNIT_DEFS } from "./content";
import {
  applyAction,
  computeCityYields,
  createGame,
  reachableTiles,
  tileAt,
  unitAt,
} from "./engine";
import type { GameEvent, GameState, Terrain, Tile, Unit } from "./types";

describe("hex math", () => {
  it("neighbors are all at distance 1", () => {
    for (const center of [{ col: 4, row: 4 }, { col: 3, row: 5 }]) {
      const ns = neighbors(center);
      expect(ns).toHaveLength(6);
      for (const n of ns) expect(hexDistance(center, n)).toBe(1);
    }
  });

  it("tilesInRange returns 1 + 3r(r+1) tiles", () => {
    expect(tilesInRange({ col: 10, row: 10 }, 1)).toHaveLength(7);
    expect(tilesInRange({ col: 10, row: 10 }, 2)).toHaveLength(19);
  });
});

describe("mapgen", () => {
  it("is deterministic for a given seed", () => {
    const a = generateMap(4, 12345);
    const b = generateMap(4, 12345);
    expect(a.tiles).toEqual(b.tiles);
    expect(a.starts).toEqual(b.starts);
  });

  it("differs across seeds", () => {
    const a = generateMap(2, 1);
    const b = generateMap(2, 2);
    expect(a.tiles).not.toEqual(b.tiles);
  });

  it("places all starts on passable land, reasonably far apart", () => {
    for (const seed of [1, 7, 42, 999]) {
      const map = generateMap(4, seed);
      expect(map.starts).toHaveLength(4);
      for (const s of map.starts) {
        const tile = map.tiles[s.row * map.width + s.col];
        expect(TERRAIN_DEFS[tile.terrain].moveCost).not.toBeNull();
      }
      for (let i = 0; i < map.starts.length; i++) {
        for (let j = i + 1; j < map.starts.length; j++) {
          expect(hexDistance(map.starts[i], map.starts[j])).toBeGreaterThanOrEqual(5);
        }
      }
    }
  });
});

const P1 = { id: "p1", name: "Alice", color: 0xff0000 };
const P2 = { id: "p2", name: "Bob", color: 0x0000ff };

/** 12x12 all-grass test map with two players; no starting units. */
function flatState(): GameState {
  const width = 12;
  const height = 12;
  const tiles: Tile[] = Array.from({ length: width * height }, () => ({
    terrain: "grass" as Terrain,
    improvement: null,
    ownerCity: null,
  }));
  return {
    turn: 1,
    mapWidth: width,
    mapHeight: height,
    tiles,
    units: {},
    cities: {},
    players: [P1, P2].map((p) => ({
      ...p,
      techs: ["agriculture"],
      researching: null,
      researchProgress: {},
      endedTurn: false,
      alive: true,
    })),
    winner: null,
    seed: 0,
    nextId: 1,
  };
}

function addUnit(state: GameState, owner: string, type: Unit["type"], col: number, row: number): Unit {
  const unit: Unit = {
    id: `u${state.nextId++}`,
    owner,
    type,
    col,
    row,
    hp: 100,
    moves: UNIT_DEFS[type].moves,
    building: null,
  };
  state.units[unit.id] = unit;
  return unit;
}

function endTurnAll(state: GameState): void {
  for (const p of state.players) {
    if (p.alive && !p.endedTurn) {
      const r = applyAction(state, p.id, { type: "endTurn" });
      expect(r.ok).toBe(true);
    }
  }
}

describe("createGame", () => {
  it("gives each player a settler and a warrior on passable tiles", () => {
    const state = createGame([P1, P2], 42);
    for (const pid of ["p1", "p2"]) {
      const units = Object.values(state.units).filter((u) => u.owner === pid);
      expect(units.map((u) => u.type).sort()).toEqual(["settler", "warrior"]);
      for (const u of units) {
        expect(TERRAIN_DEFS[tileAt(state, u).terrain].moveCost).not.toBeNull();
      }
    }
  });
});

describe("movement", () => {
  it("moves along a path and spends movement", () => {
    const state = flatState();
    const u = addUnit(state, "p1", "warrior", 5, 5);
    const r = applyAction(state, "p1", {
      type: "moveUnit",
      unitId: u.id,
      path: [{ col: 6, row: 5 }, { col: 7, row: 5 }],
    });
    expect(r.ok).toBe(true);
    expect(u.col).toBe(7);
    expect(u.moves).toBe(0);
  });

  it("rejects moving into an occupied tile", () => {
    const state = flatState();
    const u = addUnit(state, "p1", "warrior", 5, 5);
    addUnit(state, "p1", "scout", 6, 5);
    const r = applyAction(state, "p1", {
      type: "moveUnit",
      unitId: u.id,
      path: [{ col: 6, row: 5 }],
    });
    expect(r.ok).toBe(false);
  });

  it("captures an enemy civilian by moving onto it", () => {
    const state = flatState();
    const u = addUnit(state, "p1", "warrior", 5, 5);
    const civ = addUnit(state, "p2", "worker", 6, 5);
    const r = applyAction(state, "p1", {
      type: "moveUnit",
      unitId: u.id,
      path: [{ col: 6, row: 5 }],
    });
    expect(r.ok).toBe(true);
    expect(state.units[civ.id]).toBeUndefined();
    expect(u.col).toBe(6);
  });

  it("computes reachable tiles within movement range", () => {
    const state = flatState();
    const u = addUnit(state, "p1", "warrior", 5, 5); // 2 moves on grass
    const reach = reachableTiles(state, u);
    expect(reach.size).toBe(18); // two full rings on open grassland
    for (const t of reach.values()) {
      expect(hexDistance({ col: 5, row: 5 }, t.coord)).toBeLessThanOrEqual(2);
    }
  });
});

describe("cities", () => {
  it("founds a city, consumes the settler, claims borders", () => {
    const state = flatState();
    const settler = addUnit(state, "p1", "settler", 5, 5);
    const r = applyAction(state, "p1", { type: "foundCity", unitId: settler.id });
    expect(r.ok).toBe(true);
    expect(state.units[settler.id]).toBeUndefined();
    const city = Object.values(state.cities)[0];
    expect(city.owner).toBe("p1");
    expect(city.capital).toBe(true);
    expect(tileAt(state, { col: 5, row: 5 }).ownerCity).toBe(city.id);
    expect(tileAt(state, { col: 7, row: 5 }).ownerCity).toBe(city.id);
  });

  it("enforces minimum city distance", () => {
    const state = flatState();
    const s1 = addUnit(state, "p1", "settler", 5, 5);
    applyAction(state, "p1", { type: "foundCity", unitId: s1.id });
    const s2 = addUnit(state, "p1", "settler", 6, 5);
    const r = applyAction(state, "p1", { type: "foundCity", unitId: s2.id });
    expect(r.ok).toBe(false);
  });

  it("produces a warrior over several turns", () => {
    const state = flatState();
    const settler = addUnit(state, "p1", "settler", 5, 5);
    applyAction(state, "p1", { type: "foundCity", unitId: settler.id });
    const city = Object.values(state.cities)[0];
    const r = applyAction(state, "p1", {
      type: "setProduction",
      cityId: city.id,
      item: { kind: "unit", unit: "warrior" },
    });
    expect(r.ok).toBe(true);

    let produced = false;
    for (let i = 0; i < 20 && !produced; i++) {
      endTurnAll(state);
      produced = Object.values(state.units).some(
        (u) => u.owner === "p1" && u.type === "warrior",
      );
    }
    expect(produced).toBe(true);
  });

  it("grows population from food surplus", () => {
    const state = flatState();
    const settler = addUnit(state, "p1", "settler", 5, 5);
    applyAction(state, "p1", { type: "foundCity", unitId: settler.id });
    const city = Object.values(state.cities)[0];
    expect(computeCityYields(state, city).food).toBeGreaterThan(0);
    for (let i = 0; i < 15 && city.population === 1; i++) endTurnAll(state);
    expect(city.population).toBeGreaterThan(1);
  });
});

describe("combat", () => {
  it("damages both sides in melee and is deterministic", () => {
    const a = flatState();
    const b = flatState();
    for (const s of [a, b]) {
      const att = addUnit(s, "p1", "warrior", 5, 5);
      addUnit(s, "p2", "warrior", 6, 5);
      applyAction(s, "p1", { type: "attack", unitId: att.id, target: { col: 6, row: 5 } });
    }
    expect(a.units).toEqual(b.units);
    const units = Object.values(a.units);
    expect(units.every((u) => u.hp < 100)).toBe(true);
  });

  it("ranged attacks take no retaliation", () => {
    const state = flatState();
    const p1 = state.players[0];
    p1.techs.push("archery");
    const archer = addUnit(state, "p1", "archer", 5, 5);
    const target = addUnit(state, "p2", "warrior", 7, 5);
    const r = applyAction(state, "p1", {
      type: "attack",
      unitId: archer.id,
      target: { col: 7, row: 5 },
    });
    expect(r.ok).toBe(true);
    expect(archer.hp).toBe(100);
    expect(target.hp).toBeLessThan(100);
  });

  it("strong unit kills a weak one and advances into the tile", () => {
    const state = flatState();
    const sword = addUnit(state, "p1", "swordsman", 5, 5);
    const scout = addUnit(state, "p2", "scout", 6, 5);
    scout.hp = 30;
    applyAction(state, "p1", { type: "attack", unitId: sword.id, target: { col: 6, row: 5 } });
    expect(state.units[scout.id]).toBeUndefined();
    expect(sword.col).toBe(6);
  });

  it("captures a city at 0 hp and eliminates the last player standing", () => {
    const state = flatState();
    const settler = addUnit(state, "p2", "settler", 8, 8);
    applyAction(state, "p2", { type: "foundCity", unitId: settler.id });
    const city = Object.values(state.cities)[0];
    city.hp = 1;

    const sword = addUnit(state, "p1", "swordsman", 7, 8);
    const events: GameEvent[] = [];
    const r = applyAction(state, "p1", {
      type: "attack",
      unitId: sword.id,
      target: { col: 8, row: 8 },
    });
    expect(r.ok).toBe(true);
    if (r.ok) events.push(...r.events);

    expect(city.owner).toBe("p1");
    expect(events.some((e) => e.type === "cityCaptured")).toBe(true);
    expect(events.some((e) => e.type === "playerEliminated")).toBe(true);
    expect(events.some((e) => e.type === "gameWon")).toBe(true);
    expect(state.winner).toBe("p1");
  });
});

describe("research", () => {
  it("completes a tech from accumulated science", () => {
    const state = flatState();
    const settler = addUnit(state, "p1", "settler", 5, 5);
    applyAction(state, "p1", { type: "foundCity", unitId: settler.id });
    const r = applyAction(state, "p1", { type: "setResearch", tech: "pottery" });
    expect(r.ok).toBe(true);

    const p1 = () => state.players.find((p) => p.id === "p1")!;
    for (let i = 0; i < 25 && !p1().techs.includes("pottery"); i++) endTurnAll(state);
    expect(p1().techs).toContain("pottery");
  });

  it("rejects techs with missing prerequisites", () => {
    const state = flatState();
    const r = applyAction(state, "p1", { type: "setResearch", tech: "ironWorking" });
    expect(r.ok).toBe(false);
  });
});

describe("workers", () => {
  it("builds a farm after enough turns", () => {
    const state = flatState();
    const worker = addUnit(state, "p1", "worker", 5, 5);
    const r = applyAction(state, "p1", {
      type: "buildImprovement",
      unitId: worker.id,
      improvement: "farm",
    });
    expect(r.ok).toBe(true);
    for (let i = 0; i < 5; i++) endTurnAll(state);
    expect(tileAt(state, { col: 5, row: 5 }).improvement).toBe("farm");
  });
});

describe("turn flow", () => {
  it("only advances when every living player has ended turn", () => {
    const state = flatState();
    addUnit(state, "p1", "warrior", 2, 2);
    addUnit(state, "p2", "warrior", 9, 9);
    applyAction(state, "p1", { type: "endTurn" });
    expect(state.turn).toBe(1);
    applyAction(state, "p2", { type: "endTurn" });
    expect(state.turn).toBe(2);
    expect(state.players.every((p) => !p.endedTurn)).toBe(true);
  });

  it("restores movement and heals idle units on turn advance", () => {
    const state = flatState();
    const u = addUnit(state, "p1", "warrior", 5, 5);
    addUnit(state, "p2", "warrior", 9, 9);
    u.hp = 50;
    endTurnAll(state);
    expect(u.moves).toBe(UNIT_DEFS.warrior.moves);
    expect(u.hp).toBe(60);
  });
});

describe("unitAt", () => {
  it("finds units by coordinate", () => {
    const state = flatState();
    const u = addUnit(state, "p1", "warrior", 3, 4);
    expect(unitAt(state, { col: 3, row: 4 })?.id).toBe(u.id);
    expect(unitAt(state, { col: 4, row: 4 })).toBeUndefined();
  });
});
