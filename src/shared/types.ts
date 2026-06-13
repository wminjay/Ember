// Core game state types. Everything here must stay isomorphic:
// no DOM, React, or Cloudflare imports — this module runs on both
// the client and the Durable Object.

export type Terrain =
  | "ocean"
  | "coast"
  | "grass"
  | "plains"
  | "hills"
  | "forest"
  | "desert"
  | "mountain";

export type Improvement = "farm" | "mine" | "road";

export type UnitType =
  | "settler"
  | "scout"
  | "warrior"
  | "worker"
  | "archer"
  | "spearman"
  | "swordsman"
  | "catapult";

export type BuildingType = "granary" | "barracks" | "walls" | "library" | "market";

export type TechId =
  | "agriculture"
  | "pottery"
  | "archery"
  | "mining"
  | "animalHusbandry"
  | "calendar"
  | "wheel"
  | "writing"
  | "bronzeWorking"
  | "masonry"
  | "currency"
  | "ironWorking"
  | "mathematics"
  | "construction"
  | "philosophy";

/** Position on the rectangular hex map (odd-r offset coordinates, pointy-top). */
export interface Coord {
  col: number;
  row: number;
}

export interface Tile {
  terrain: Terrain;
  improvement: Improvement | null;
  /** City id whose borders contain this tile, if any. */
  ownerCity: string | null;
}

export interface Unit {
  id: string;
  owner: string;
  type: UnitType;
  col: number;
  row: number;
  /** 0–100 */
  hp: number;
  /** Movement points remaining this turn. */
  moves: number;
  /** Worker improvement in progress on the current tile. */
  building: { improvement: Improvement; turnsLeft: number } | null;
}

export type ProductionItem =
  | { kind: "unit"; unit: UnitType }
  | { kind: "building"; building: BuildingType };

export interface City {
  id: string;
  owner: string;
  name: string;
  col: number;
  row: number;
  population: number;
  foodStored: number;
  /** City defense HP, 0–100. Heals over time; melee capture at 0. */
  hp: number;
  buildings: BuildingType[];
  production: { item: ProductionItem; progress: number } | null;
  /** True for a player's first city (capital). */
  capital: boolean;
}

export interface PlayerState {
  id: string;
  name: string;
  /** 0xRRGGBB display color. */
  color: number;
  techs: TechId[];
  researching: TechId | null;
  /** Partial progress per tech, so switching research loses nothing. */
  researchProgress: Partial<Record<TechId, number>>;
  endedTurn: boolean;
  alive: boolean;
}

export interface GameState {
  turn: number;
  mapWidth: number;
  mapHeight: number;
  /** Row-major: tiles[row * mapWidth + col]. */
  tiles: Tile[];
  units: Record<string, Unit>;
  cities: Record<string, City>;
  players: PlayerState[];
  winner: string | null;
  seed: number;
  /** Monotonic counter for generating unit/city ids deterministically. */
  nextId: number;
}

export type GameAction =
  | { type: "moveUnit"; unitId: string; path: Coord[] }
  | { type: "attack"; unitId: string; target: Coord }
  | { type: "foundCity"; unitId: string }
  | { type: "buildImprovement"; unitId: string; improvement: Improvement }
  | { type: "disbandUnit"; unitId: string }
  | { type: "setProduction"; cityId: string; item: ProductionItem | null }
  | { type: "setResearch"; tech: TechId }
  | { type: "endTurn" };

/**
 * UI-facing events emitted while applying an action. Clients replay the
 * action through the shared engine themselves; events exist so the UI can
 * announce what happened (combat toasts, victory banners, ...).
 */
export type GameEvent =
  | { type: "combat"; attackerId: string; defenderId: string; attackerDamage: number; defenderDamage: number; attackerDied: boolean; defenderDied: boolean }
  | { type: "cityAttacked"; attackerId: string; cityId: string; damage: number }
  | { type: "cityCaptured"; cityId: string; byPlayer: string; fromPlayer: string }
  | { type: "cityFounded"; cityId: string; byPlayer: string }
  | { type: "techCompleted"; playerId: string; tech: TechId }
  | { type: "productionCompleted"; cityId: string; item: ProductionItem }
  | { type: "playerEliminated"; playerId: string }
  | { type: "turnAdvanced"; turn: number }
  | { type: "gameWon"; playerId: string };
