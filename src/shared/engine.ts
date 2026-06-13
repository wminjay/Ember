// Authoritative, deterministic game rules. The Durable Object applies
// actions here and broadcasts the accepted action; every client replays
// it through this same module, so all replicas stay byte-identical.
// Nothing in this file may use Math.random, Date, or iteration orders
// that differ between runtimes.

import {
  BASE_SCIENCE_PER_CITY,
  BUILDING_DEFS,
  CITY_BASE_HP,
  CITY_BORDER_RADIUS,
  CITY_HEAL_PER_TURN,
  CITY_MIN_DISTANCE,
  CITY_NAMES,
  FOOD_PER_POP,
  IMPROVEMENT_DEFS,
  ROAD_MOVE_COST,
  TECH_DEFS,
  TERRAIN_DEFS,
  UNIT_DEFS,
  UNIT_HEAL_PER_TURN,
  cityDefenseStrength,
  growthThreshold,
  isCivilian,
} from "./content";
import { coordKey, hexDistance, neighbors, sameCoord, tilesInRange } from "./hex";
import { generateMap } from "./mapgen";
import type {
  City,
  Coord,
  GameAction,
  GameEvent,
  GameState,
  Improvement,
  PlayerState,
  ProductionItem,
  TechId,
  Unit,
} from "./types";

export type ActionResult =
  | { ok: true; events: GameEvent[] }
  | { ok: false; error: string };

// ---------------------------------------------------------------------------
// Game creation

export interface NewGamePlayer {
  id: string;
  name: string;
  color: number;
}

export function createGame(players: NewGamePlayer[], seed: number): GameState {
  const map = generateMap(players.length, seed);
  const state: GameState = {
    turn: 1,
    mapWidth: map.width,
    mapHeight: map.height,
    tiles: map.tiles,
    units: {},
    cities: {},
    players: players.map((p) => ({
      id: p.id,
      name: p.name,
      color: p.color,
      techs: ["agriculture"],
      researching: null,
      researchProgress: {},
      endedTurn: false,
      alive: true,
    })),
    winner: null,
    seed,
    nextId: 1,
  };

  players.forEach((p, i) => {
    const start = map.starts[i];
    spawnUnit(state, p.id, "settler", start);
    const escort = neighbors(start).find(
      (n) => inBounds(state, n) && isPassable(state, n) && !unitAt(state, n),
    );
    spawnUnit(state, p.id, "warrior", escort ?? start);
  });

  return state;
}

// ---------------------------------------------------------------------------
// Lookups

export function inBounds(state: GameState, c: Coord): boolean {
  return c.col >= 0 && c.row >= 0 && c.col < state.mapWidth && c.row < state.mapHeight;
}

export function tileAt(state: GameState, c: Coord) {
  return state.tiles[c.row * state.mapWidth + c.col];
}

export function isPassable(state: GameState, c: Coord): boolean {
  return TERRAIN_DEFS[tileAt(state, c).terrain].moveCost !== null;
}

export function unitAt(state: GameState, c: Coord): Unit | undefined {
  for (const id of Object.keys(state.units)) {
    const u = state.units[id];
    if (u.col === c.col && u.row === c.row) return u;
  }
  return undefined;
}

export function cityAt(state: GameState, c: Coord): City | undefined {
  for (const id of Object.keys(state.cities)) {
    const city = state.cities[id];
    if (city.col === c.col && city.row === c.row) return city;
  }
  return undefined;
}

export function getPlayer(state: GameState, id: string): PlayerState | undefined {
  return state.players.find((p) => p.id === id);
}

export function hasTech(player: PlayerState, tech: TechId): boolean {
  return player.techs.includes(tech);
}

function nextId(state: GameState, prefix: string): string {
  return `${prefix}${state.nextId++}`;
}

function spawnUnit(state: GameState, owner: string, type: Unit["type"], c: Coord): Unit {
  const unit: Unit = {
    id: nextId(state, "u"),
    owner,
    type,
    col: c.col,
    row: c.row,
    hp: 100,
    moves: UNIT_DEFS[type].moves,
    building: null,
  };
  state.units[unit.id] = unit;
  return unit;
}

/** Movement cost for entering a tile; null if impassable. Roads override terrain. */
export function moveCostInto(state: GameState, c: Coord): number | null {
  const tile = tileAt(state, c);
  const base = TERRAIN_DEFS[tile.terrain].moveCost;
  if (base === null) return null;
  return tile.improvement === "road" ? ROAD_MOVE_COST : base;
}

// ---------------------------------------------------------------------------
// Action application

export function applyAction(state: GameState, playerId: string, action: GameAction): ActionResult {
  if (state.winner !== null) return { ok: false, error: "The game is over" };
  const player = getPlayer(state, playerId);
  if (!player || !player.alive) return { ok: false, error: "Player is not in the game" };

  switch (action.type) {
    case "moveUnit":
      return doMoveUnit(state, player, action.unitId, action.path);
    case "attack":
      return doAttack(state, player, action.unitId, action.target);
    case "foundCity":
      return doFoundCity(state, player, action.unitId);
    case "buildImprovement":
      return doBuildImprovement(state, player, action.unitId, action.improvement);
    case "disbandUnit":
      return doDisband(state, player, action.unitId);
    case "setProduction":
      return doSetProduction(state, player, action.cityId, action.item);
    case "setResearch":
      return doSetResearch(state, player, action.tech);
    case "endTurn":
      return doEndTurn(state, player);
  }
}

function ownUnit(state: GameState, player: PlayerState, unitId: string): Unit | null {
  const unit = state.units[unitId];
  if (!unit || unit.owner !== player.id) return null;
  return unit;
}

function doMoveUnit(state: GameState, player: PlayerState, unitId: string, path: Coord[]): ActionResult {
  const unit = ownUnit(state, player, unitId);
  if (!unit) return { ok: false, error: "Unit not found" };
  if (path.length === 0) return { ok: false, error: "Empty path" };
  if (unit.moves <= 0) return { ok: false, error: "No movement left" };

  const events: GameEvent[] = [];
  let pos: Coord = { col: unit.col, row: unit.row };
  for (let i = 0; i < path.length; i++) {
    const step = path[i];
    if (unit.moves <= 0) break;
    if (!inBounds(state, step)) return { ok: false, error: "Path leaves the map" };
    if (hexDistance(pos, step) !== 1) return { ok: false, error: "Path steps must be adjacent" };
    const cost = moveCostInto(state, step);
    if (cost === null) return { ok: false, error: "Impassable terrain" };

    const city = cityAt(state, step);
    if (city && city.owner !== player.id) return { ok: false, error: "Cannot enter an enemy city" };

    const occupant = unitAt(state, step);
    if (occupant) {
      const isLastStep = i === path.length - 1;
      const capturable =
        isLastStep &&
        occupant.owner !== player.id &&
        isCivilian(occupant.type) &&
        !isCivilian(unit.type);
      if (!capturable) return { ok: false, error: "Tile is occupied" };
      delete state.units[occupant.id];
      checkElimination(state, occupant.owner, events);
    }

    pos = step;
    unit.col = step.col;
    unit.row = step.row;
    unit.moves = Math.max(0, unit.moves - cost);
    unit.building = null; // moving cancels any improvement in progress
  }
  return { ok: true, events };
}

function healthFactor(hp: number): number {
  return 0.5 + 0.5 * (hp / 100);
}

function clampDamage(raw: number): number {
  return Math.max(5, Math.min(100, Math.round(raw)));
}

function doAttack(state: GameState, player: PlayerState, unitId: string, target: Coord): ActionResult {
  const unit = ownUnit(state, player, unitId);
  if (!unit) return { ok: false, error: "Unit not found" };
  if (unit.moves <= 0) return { ok: false, error: "No movement left" };
  const def = UNIT_DEFS[unit.type];
  if (def.strength === 0) return { ok: false, error: "Civilians cannot attack" };
  if (!inBounds(state, target)) return { ok: false, error: "Target is off the map" };

  const range = def.ranged?.range ?? 1;
  const dist = hexDistance({ col: unit.col, row: unit.row }, target);
  if (dist < 1 || dist > range) return { ok: false, error: "Target out of range" };

  const isRanged = def.ranged !== null;
  const attackStrength =
    (isRanged ? def.ranged!.strength : def.strength) * healthFactor(unit.hp);
  const events: GameEvent[] = [];

  const targetCity = cityAt(state, target);
  const targetUnit = unitAt(state, target);

  if (targetUnit && targetUnit.owner !== player.id) {
    // A garrisoned city defends with city strength via the city branch below
    // only when no unit is present; units always defend their tile first.
    const defenderDef = UNIT_DEFS[targetUnit.type];
    if (isCivilian(targetUnit.type)) {
      // Undefended civilian: dies (ranged) or is overrun (melee moves in).
      delete state.units[targetUnit.id];
      events.push({
        type: "combat",
        attackerId: unit.id,
        defenderId: targetUnit.id,
        attackerDamage: 0,
        defenderDamage: 100,
        attackerDied: false,
        defenderDied: true,
      });
      if (!isRanged && !targetCity) {
        unit.col = target.col;
        unit.row = target.row;
      }
      unit.moves = 0;
      checkElimination(state, targetUnit.owner, events);
      return { ok: true, events };
    }

    const terrainBonus = TERRAIN_DEFS[tileAt(state, target).terrain].defenseBonus;
    const defendStrength =
      defenderDef.strength * healthFactor(targetUnit.hp) * (1 + terrainBonus);
    const damageToDefender = clampDamage((28 * attackStrength) / defendStrength);
    const damageToAttacker = isRanged
      ? 0
      : clampDamage((28 * defendStrength) / attackStrength);

    targetUnit.hp -= damageToDefender;
    unit.hp -= damageToAttacker;
    const defenderDied = targetUnit.hp <= 0;
    if (defenderDied) {
      delete state.units[targetUnit.id];
      unit.hp = Math.max(1, unit.hp); // the victor never dies on the same strike
      if (!isRanged && !targetCity) {
        unit.col = target.col;
        unit.row = target.row;
      }
    }
    const attackerDied = unit.hp <= 0;
    if (attackerDied) delete state.units[unit.id];
    else unit.moves = 0;

    events.push({
      type: "combat",
      attackerId: unit.id,
      defenderId: targetUnit.id,
      attackerDamage: damageToAttacker,
      defenderDamage: damageToDefender,
      attackerDied,
      defenderDied,
    });
    if (defenderDied) checkElimination(state, targetUnit.owner, events);
    if (attackerDied) checkElimination(state, player.id, events);
    return { ok: true, events };
  }

  if (targetCity && targetCity.owner !== player.id) {
    const defendStrength =
      cityDefenseStrength(targetCity.population, targetCity.buildings) *
      healthFactor(Math.max(targetCity.hp, 10));
    const damageToCity = clampDamage((28 * attackStrength) / defendStrength);
    const damageToAttacker = isRanged
      ? 0
      : clampDamage((28 * defendStrength) / attackStrength);

    unit.hp -= damageToAttacker;
    const attackerDied = unit.hp <= 0;

    if (!isRanged && targetCity.hp - damageToCity <= 0 && !attackerDied) {
      captureCity(state, targetCity, player.id, events);
      targetCity.hp = 50;
      unit.col = target.col;
      unit.row = target.row;
      unit.moves = 0;
      return { ok: true, events };
    }

    targetCity.hp = Math.max(isRanged ? 1 : 0, targetCity.hp - damageToCity);
    events.push({
      type: "cityAttacked",
      attackerId: unit.id,
      cityId: targetCity.id,
      damage: damageToCity,
    });
    if (attackerDied) {
      delete state.units[unit.id];
      checkElimination(state, player.id, events);
    } else {
      unit.moves = 0;
    }
    return { ok: true, events };
  }

  return { ok: false, error: "Nothing to attack there" };
}

function captureCity(state: GameState, city: City, byPlayer: string, events: GameEvent[]): void {
  const fromPlayer = city.owner;
  city.owner = byPlayer;
  city.population = Math.max(1, city.population - 1);
  city.production = null;
  events.push({ type: "cityCaptured", cityId: city.id, byPlayer, fromPlayer });
  checkElimination(state, fromPlayer, events);
}

function doFoundCity(state: GameState, player: PlayerState, unitId: string): ActionResult {
  const unit = ownUnit(state, player, unitId);
  if (!unit) return { ok: false, error: "Unit not found" };
  if (unit.type !== "settler") return { ok: false, error: "Only settlers can found cities" };
  if (unit.moves <= 0) return { ok: false, error: "No movement left" };
  const pos = { col: unit.col, row: unit.row };
  if (!isPassable(state, pos)) return { ok: false, error: "Cannot settle here" };
  for (const id of Object.keys(state.cities)) {
    const c = state.cities[id];
    if (hexDistance(pos, { col: c.col, row: c.row }) < CITY_MIN_DISTANCE) {
      return { ok: false, error: `Too close to ${c.name}` };
    }
  }

  const cityCount = Object.keys(state.cities).length;
  const city: City = {
    id: nextId(state, "c"),
    owner: player.id,
    name: CITY_NAMES[cityCount % CITY_NAMES.length],
    col: pos.col,
    row: pos.row,
    population: 1,
    foodStored: 0,
    hp: CITY_BASE_HP,
    buildings: [],
    production: null,
    capital: !Object.keys(state.cities).some((id) => state.cities[id].owner === player.id),
  };
  state.cities[city.id] = city;
  for (const c of tilesInRange(pos, CITY_BORDER_RADIUS)) {
    if (!inBounds(state, c)) continue;
    const tile = tileAt(state, c);
    tile.ownerCity ??= city.id;
  }
  delete state.units[unit.id];

  const events: GameEvent[] = [{ type: "cityFounded", cityId: city.id, byPlayer: player.id }];
  return { ok: true, events };
}

function doBuildImprovement(
  state: GameState,
  player: PlayerState,
  unitId: string,
  improvement: Improvement,
): ActionResult {
  const unit = ownUnit(state, player, unitId);
  if (!unit) return { ok: false, error: "Unit not found" };
  if (unit.type !== "worker") return { ok: false, error: "Only workers can build improvements" };
  if (unit.moves <= 0) return { ok: false, error: "No movement left" };
  const def = IMPROVEMENT_DEFS[improvement];
  if (!hasTech(player, def.requiresTech)) {
    return { ok: false, error: `Requires ${TECH_DEFS[def.requiresTech].name}` };
  }
  const pos = { col: unit.col, row: unit.row };
  const tile = tileAt(state, pos);
  if (cityAt(state, pos)) return { ok: false, error: "Cannot improve a city tile" };
  if (!def.validTerrain.includes(tile.terrain)) {
    return { ok: false, error: `Cannot build a ${def.name.toLowerCase()} here` };
  }
  if (tile.improvement === improvement) return { ok: false, error: "Already built here" };

  unit.building = { improvement, turnsLeft: def.buildTurns };
  unit.moves = 0;
  return { ok: true, events: [] };
}

function doDisband(state: GameState, player: PlayerState, unitId: string): ActionResult {
  const unit = ownUnit(state, player, unitId);
  if (!unit) return { ok: false, error: "Unit not found" };
  delete state.units[unit.id];
  const events: GameEvent[] = [];
  checkElimination(state, player.id, events);
  return { ok: true, events };
}

function doSetProduction(
  state: GameState,
  player: PlayerState,
  cityId: string,
  item: ProductionItem | null,
): ActionResult {
  const city = state.cities[cityId];
  if (!city || city.owner !== player.id) return { ok: false, error: "City not found" };
  if (item === null) {
    city.production = null;
    return { ok: true, events: [] };
  }
  if (item.kind === "unit") {
    const def = UNIT_DEFS[item.unit];
    if (def.requiresTech && !hasTech(player, def.requiresTech)) {
      return { ok: false, error: `Requires ${TECH_DEFS[def.requiresTech].name}` };
    }
  } else {
    const def = BUILDING_DEFS[item.building];
    if (!hasTech(player, def.requiresTech)) {
      return { ok: false, error: `Requires ${TECH_DEFS[def.requiresTech].name}` };
    }
    if (city.buildings.includes(item.building)) {
      return { ok: false, error: "Already built in this city" };
    }
  }
  // Progress carries over when switching items (no production is wasted).
  const progress = city.production?.progress ?? 0;
  city.production = { item, progress };
  return { ok: true, events: [] };
}

function doSetResearch(_state: GameState, player: PlayerState, tech: TechId): ActionResult {
  if (hasTech(player, tech)) return { ok: false, error: "Already researched" };
  const def = TECH_DEFS[tech];
  const missing = def.requires.filter((t) => !hasTech(player, t));
  if (missing.length > 0) {
    return { ok: false, error: `Requires ${missing.map((t) => TECH_DEFS[t].name).join(", ")}` };
  }
  player.researching = tech;
  return { ok: true, events: [] };
}

function doEndTurn(state: GameState, player: PlayerState): ActionResult {
  if (player.endedTurn) return { ok: false, error: "Turn already ended" };
  player.endedTurn = true;
  const events: GameEvent[] = [];
  if (state.players.every((p) => !p.alive || p.endedTurn)) {
    advanceTurn(state, events);
  }
  return { ok: true, events };
}

// ---------------------------------------------------------------------------
// Turn advance

export interface CityYields {
  food: number;
  production: number;
  science: number;
}

function workedTileYield(state: GameState, player: PlayerState, c: Coord): { food: number; production: number } {
  const tile = tileAt(state, c);
  const terrain = TERRAIN_DEFS[tile.terrain];
  let food = terrain.food;
  let production = terrain.production;
  if (tile.improvement) {
    food += IMPROVEMENT_DEFS[tile.improvement].food;
    production += IMPROVEMENT_DEFS[tile.improvement].production;
  }
  if (tile.terrain === "grass" && hasTech(player, "animalHusbandry")) food += 1;
  if (tile.terrain === "forest" && hasTech(player, "calendar")) food += 1;
  if (tile.terrain === "hills" && hasTech(player, "construction")) production += 1;
  return { food, production };
}

export function computeCityYields(state: GameState, city: City): CityYields {
  const player = getPlayer(state, city.owner)!;
  const center = { col: city.col, row: city.row };

  // The city works its center tile plus its best `population` border tiles.
  const candidates: Array<{ food: number; production: number }> = [];
  for (const c of tilesInRange(center, CITY_BORDER_RADIUS)) {
    if (!inBounds(state, c) || sameCoord(c, center)) continue;
    if (tileAt(state, c).ownerCity !== city.id) continue;
    candidates.push(workedTileYield(state, player, c));
  }
  candidates.sort((a, b) => {
    const total = b.food + b.production - (a.food + a.production);
    return total !== 0 ? total : b.food - a.food;
  });

  const centerYield = workedTileYield(state, player, center);
  let food = Math.max(centerYield.food, 2);
  let production = Math.max(centerYield.production, 1) + 1; // +1 base city production
  for (const t of candidates.slice(0, city.population)) {
    food += t.food;
    production += t.production;
  }

  let science = BASE_SCIENCE_PER_CITY + Math.floor(city.population / 2);
  for (const b of city.buildings) {
    const def = BUILDING_DEFS[b];
    food += def.food;
    production += def.production;
    science += def.science;
  }
  if (city.capital && hasTech(player, "philosophy")) science += 3;

  food -= city.population * FOOD_PER_POP;
  return { food, production, science };
}

function completeProduction(state: GameState, city: City, events: GameEvent[]): boolean {
  const item = city.production!.item;
  if (item.kind === "building") {
    city.buildings.push(item.building);
    city.production = null;
    events.push({ type: "productionCompleted", cityId: city.id, item });
    return true;
  }
  // Spawn on the city tile, or the first free passable neighbor.
  const center = { col: city.col, row: city.row };
  let spot: Coord | null = unitAt(state, center) ? null : center;
  if (!spot) {
    spot =
      neighbors(center).find(
        (n) =>
          inBounds(state, n) &&
          isPassable(state, n) &&
          !unitAt(state, n) &&
          cityAt(state, n) === undefined,
      ) ?? null;
  }
  if (!spot) return false; // no room: hold the finished unit until space frees up
  spawnUnit(state, city.owner, item.unit, spot);
  city.production = null;
  events.push({ type: "productionCompleted", cityId: city.id, item });
  return true;
}

export function advanceTurn(state: GameState, events: GameEvent[]): void {
  const scienceByPlayer = new Map<string, number>();

  for (const cityId of Object.keys(state.cities)) {
    const city = state.cities[cityId];
    const yields = computeCityYields(state, city);

    city.foodStored += yields.food;
    const threshold = growthThreshold(city.population);
    if (city.foodStored >= threshold) {
      city.population += 1;
      city.foodStored -= threshold;
    } else if (city.foodStored < 0) {
      city.population = Math.max(1, city.population - 1);
      city.foodStored = 0;
    }

    if (city.production) {
      city.production.progress += yields.production;
      const cost =
        city.production.item.kind === "unit"
          ? UNIT_DEFS[city.production.item.unit].cost
          : BUILDING_DEFS[city.production.item.building].cost;
      if (city.production.progress >= cost) {
        if (!completeProduction(state, city, events)) {
          // No room to place the unit: hold at full progress until space frees up.
          city.production.progress = cost;
        }
      }
    }

    city.hp = Math.min(CITY_BASE_HP, city.hp + CITY_HEAL_PER_TURN);
    scienceByPlayer.set(city.owner, (scienceByPlayer.get(city.owner) ?? 0) + yields.science);
  }

  for (const player of state.players) {
    if (!player.alive) continue;
    const science = scienceByPlayer.get(player.id) ?? 0;
    if (player.researching) {
      const tech = player.researching;
      const progress = (player.researchProgress[tech] ?? 0) + science;
      if (progress >= TECH_DEFS[tech].cost) {
        player.techs.push(tech);
        delete player.researchProgress[tech];
        player.researching = null;
        events.push({ type: "techCompleted", playerId: player.id, tech });
      } else {
        player.researchProgress[tech] = progress;
      }
    }
    player.endedTurn = false;
  }

  for (const unitId of Object.keys(state.units)) {
    const unit = state.units[unitId];
    const def = UNIT_DEFS[unit.type];
    if (unit.building) {
      unit.building.turnsLeft -= 1;
      if (unit.building.turnsLeft <= 0) {
        tileAt(state, unit).improvement = unit.building.improvement;
        unit.building = null;
      }
    } else if (unit.moves >= def.moves) {
      // Unit idled this turn: heal.
      unit.hp = Math.min(100, unit.hp + UNIT_HEAL_PER_TURN);
    }
    unit.moves = def.moves;
  }

  state.turn += 1;
  events.push({ type: "turnAdvanced", turn: state.turn });
}

// ---------------------------------------------------------------------------
// Elimination & victory

function checkElimination(state: GameState, playerId: string, events: GameEvent[]): void {
  const player = getPlayer(state, playerId);
  if (!player || !player.alive) return;
  const hasCity = Object.keys(state.cities).some((id) => state.cities[id].owner === playerId);
  if (hasCity) return;
  const hasSettler = Object.keys(state.units).some(
    (id) => state.units[id].owner === playerId && state.units[id].type === "settler",
  );
  if (hasSettler) return;

  player.alive = false;
  for (const id of Object.keys(state.units)) {
    if (state.units[id].owner === playerId) delete state.units[id];
  }
  events.push({ type: "playerEliminated", playerId });

  const alive = state.players.filter((p) => p.alive);
  if (alive.length === 1 && state.winner === null) {
    state.winner = alive[0].id;
    events.push({ type: "gameWon", playerId: alive[0].id });
  }
}

// ---------------------------------------------------------------------------
// Client-side helpers (legal-move highlighting; not used by the server)

export interface ReachableTile {
  coord: Coord;
  path: Coord[];
  movesLeft: number;
}

/**
 * Dijkstra over remaining movement. A unit may always take one step into a
 * passable tile while it has any movement left, so reachability maximizes
 * remaining moves per tile.
 */
export function reachableTiles(state: GameState, unit: Unit): Map<string, ReachableTile> {
  const start: Coord = { col: unit.col, row: unit.row };
  const best = new Map<string, ReachableTile>();
  const frontier: ReachableTile[] = [{ coord: start, path: [], movesLeft: unit.moves }];
  best.set(coordKey(start), frontier[0]);

  while (frontier.length > 0) {
    // Pop the entry with the most remaining movement (small maps: O(n) is fine).
    let bestIdx = 0;
    for (let i = 1; i < frontier.length; i++) {
      if (frontier[i].movesLeft > frontier[bestIdx].movesLeft) bestIdx = i;
    }
    const current = frontier.splice(bestIdx, 1)[0];
    if (current.movesLeft <= 0) continue;

    for (const n of neighbors(current.coord)) {
      if (!inBounds(state, n)) continue;
      const cost = moveCostInto(state, n);
      if (cost === null) continue;
      const city = cityAt(state, n);
      if (city && city.owner !== unit.owner) continue;
      const occupant = unitAt(state, n);
      if (occupant) continue; // occupied tiles are neither destinations nor corridors
      const movesLeft = Math.max(0, current.movesLeft - cost);
      const key = coordKey(n);
      const existing = best.get(key);
      if (existing && existing.movesLeft >= movesLeft) continue;
      const entry: ReachableTile = {
        coord: n,
        path: [...current.path, n],
        movesLeft,
      };
      best.set(key, entry);
      frontier.push(entry);
    }
  }

  best.delete(coordKey(start));
  return best;
}

/** Enemy units/cities this unit could attack right now. */
export function attackableTiles(state: GameState, unit: Unit): Coord[] {
  const def = UNIT_DEFS[unit.type];
  if (def.strength === 0 || unit.moves <= 0) return [];
  const range = def.ranged?.range ?? 1;
  const result: Coord[] = [];
  for (const c of tilesInRange({ col: unit.col, row: unit.row }, range)) {
    if (!inBounds(state, c) || sameCoord(c, { col: unit.col, row: unit.row })) continue;
    const enemyUnit = unitAt(state, c);
    const enemyCity = cityAt(state, c);
    if ((enemyUnit && enemyUnit.owner !== unit.owner) || (enemyCity && enemyCity.owner !== unit.owner)) {
      result.push(c);
    }
  }
  return result;
}
