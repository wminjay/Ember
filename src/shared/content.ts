// Static game content: units, buildings, techs, terrain.

import type {
  BuildingType,
  Improvement,
  TechId,
  Terrain,
  UnitType,
} from "./types";

export interface TerrainDef {
  name: string;
  /** Movement points to enter; null = impassable. */
  moveCost: number | null;
  food: number;
  production: number;
  /** Defender strength multiplier bonus (0.25 = +25%). */
  defenseBonus: number;
  water: boolean;
}

export const TERRAIN_DEFS: Record<Terrain, TerrainDef> = {
  ocean:    { name: "Ocean",    moveCost: null, food: 1, production: 0, defenseBonus: 0,    water: true },
  coast:    { name: "Coast",    moveCost: null, food: 1, production: 0, defenseBonus: 0,    water: true },
  grass:    { name: "Grassland",moveCost: 1,    food: 2, production: 0, defenseBonus: 0,    water: false },
  plains:   { name: "Plains",   moveCost: 1,    food: 1, production: 1, defenseBonus: 0,    water: false },
  hills:    { name: "Hills",    moveCost: 2,    food: 0, production: 2, defenseBonus: 0.25, water: false },
  forest:   { name: "Forest",   moveCost: 2,    food: 1, production: 1, defenseBonus: 0.25, water: false },
  desert:   { name: "Desert",   moveCost: 1,    food: 0, production: 0, defenseBonus: 0,    water: false },
  mountain: { name: "Mountain", moveCost: null, food: 0, production: 0, defenseBonus: 0,    water: false },
};

export interface UnitDef {
  name: string;
  cost: number;
  /** Melee/defense strength. 0 = civilian (cannot fight, captured/killed freely). */
  strength: number;
  ranged: { range: number; strength: number } | null;
  moves: number;
  sight: number;
  requiresTech: TechId | null;
}

export const UNIT_DEFS: Record<UnitType, UnitDef> = {
  settler:   { name: "Settler",   cost: 80, strength: 0,  ranged: null, moves: 2, sight: 2, requiresTech: null },
  worker:    { name: "Worker",    cost: 50, strength: 0,  ranged: null, moves: 2, sight: 2, requiresTech: null },
  scout:     { name: "Scout",     cost: 25, strength: 4,  ranged: null, moves: 3, sight: 3, requiresTech: null },
  warrior:   { name: "Warrior",   cost: 40, strength: 8,  ranged: null, moves: 2, sight: 2, requiresTech: null },
  archer:    { name: "Archer",    cost: 50, strength: 5,  ranged: { range: 2, strength: 7 },  moves: 2, sight: 2, requiresTech: "archery" },
  spearman:  { name: "Spearman",  cost: 56, strength: 11, ranged: null, moves: 2, sight: 2, requiresTech: "bronzeWorking" },
  swordsman: { name: "Swordsman", cost: 75, strength: 14, ranged: null, moves: 2, sight: 2, requiresTech: "ironWorking" },
  catapult:  { name: "Catapult",  cost: 75, strength: 4,  ranged: { range: 2, strength: 14 }, moves: 2, sight: 2, requiresTech: "mathematics" },
};

export function isCivilian(type: UnitType): boolean {
  return UNIT_DEFS[type].strength === 0;
}

export interface BuildingDef {
  name: string;
  cost: number;
  requiresTech: TechId;
  food: number;
  production: number;
  science: number;
  /** Added to city defense strength. */
  defense: number;
  description: string;
}

export const BUILDING_DEFS: Record<BuildingType, BuildingDef> = {
  granary:  { name: "Granary",  cost: 60, requiresTech: "pottery",       food: 2, production: 0, science: 0, defense: 0, description: "+2 food" },
  library:  { name: "Library",  cost: 75, requiresTech: "writing",       food: 0, production: 0, science: 2, defense: 0, description: "+2 science" },
  market:   { name: "Market",   cost: 80, requiresTech: "currency",      food: 0, production: 2, science: 0, defense: 0, description: "+2 production" },
  barracks: { name: "Barracks", cost: 65, requiresTech: "bronzeWorking", food: 0, production: 0, science: 0, defense: 3, description: "+3 city defense" },
  walls:    { name: "Walls",    cost: 70, requiresTech: "masonry",       food: 0, production: 0, science: 0, defense: 6, description: "+6 city defense" },
};

export interface TechDef {
  name: string;
  cost: number;
  requires: TechId[];
  /** Human-readable summary of what it unlocks (UI only). */
  unlocks: string;
}

export const TECH_DEFS: Record<TechId, TechDef> = {
  agriculture:     { name: "Agriculture",      cost: 0,   requires: [],                 unlocks: "Farms (starting tech)" },
  pottery:         { name: "Pottery",          cost: 30,  requires: ["agriculture"],    unlocks: "Granary" },
  archery:         { name: "Archery",          cost: 30,  requires: ["agriculture"],    unlocks: "Archer" },
  mining:          { name: "Mining",           cost: 30,  requires: ["agriculture"],    unlocks: "Mines" },
  animalHusbandry: { name: "Animal Husbandry", cost: 30,  requires: ["agriculture"],    unlocks: "+1 food on grassland" },
  calendar:        { name: "Calendar",         cost: 55,  requires: ["pottery"],        unlocks: "+1 food on forest" },
  wheel:           { name: "The Wheel",        cost: 55,  requires: ["animalHusbandry"],unlocks: "Roads" },
  writing:         { name: "Writing",          cost: 55,  requires: ["pottery"],        unlocks: "Library" },
  bronzeWorking:   { name: "Bronze Working",   cost: 55,  requires: ["mining"],         unlocks: "Spearman, Barracks" },
  masonry:         { name: "Masonry",          cost: 55,  requires: ["mining"],         unlocks: "Walls" },
  currency:        { name: "Currency",         cost: 85,  requires: ["writing"],        unlocks: "Market" },
  ironWorking:     { name: "Iron Working",     cost: 95,  requires: ["bronzeWorking"],  unlocks: "Swordsman" },
  mathematics:     { name: "Mathematics",      cost: 95,  requires: ["wheel"],          unlocks: "Catapult" },
  construction:    { name: "Construction",     cost: 115, requires: ["masonry"],        unlocks: "+1 production on hills" },
  philosophy:      { name: "Philosophy",       cost: 115, requires: ["writing"],        unlocks: "+3 science in capital" },
};

export interface ImprovementDef {
  name: string;
  buildTurns: number;
  requiresTech: TechId;
  validTerrain: Terrain[];
  food: number;
  production: number;
}

export const IMPROVEMENT_DEFS: Record<Improvement, ImprovementDef> = {
  farm: { name: "Farm", buildTurns: 4, requiresTech: "agriculture", validTerrain: ["grass", "plains", "desert"], food: 1, production: 0 },
  mine: { name: "Mine", buildTurns: 5, requiresTech: "mining",      validTerrain: ["hills"],                     food: 0, production: 1 },
  road: { name: "Road", buildTurns: 3, requiresTech: "wheel",       validTerrain: ["grass", "plains", "desert", "hills", "forest"], food: 0, production: 0 },
};

/** City names assigned in founding order across the whole game. */
export const CITY_NAMES = [
  "Emberhold", "Brightwater", "Stonereach", "Ashford", "Goldenvale",
  "Thornbury", "Mistral", "Ironcliff", "Suncrest", "Ravenmoor",
  "Windmere", "Oakhaven", "Frostgate", "Silverbrook", "Duskwall",
  "Highspire", "Marrowfen", "Larkspur", "Coppermill", "Starfall",
  "Greyharbor", "Wolfden", "Amberfield", "Nightvale",
];

// Gameplay tuning constants.
export const CITY_BASE_HP = 100;
export const CITY_BASE_STRENGTH = 6;
export const CITY_HEAL_PER_TURN = 20;
export const UNIT_HEAL_PER_TURN = 10;
export const CITY_MIN_DISTANCE = 3;
export const CITY_BORDER_RADIUS = 2;
export const CITY_SIGHT = 2;
export const BASE_SCIENCE_PER_CITY = 2;
export const FOOD_PER_POP = 2;
export const ROAD_MOVE_COST = 0.5;

export function growthThreshold(population: number): number {
  return 10 + population * 8;
}

export function cityDefenseStrength(population: number, buildings: BuildingType[]): number {
  let s = CITY_BASE_STRENGTH + population;
  for (const b of buildings) s += BUILDING_DEFS[b].defense;
  return s;
}
