// Seeded procedural map generation. Produces a single large landmass
// (pangaea) so every player is reachable by land — there are no naval
// units in v1.

import { mulberry32, type Rng } from "./rng";
import { neighbors } from "./hex";
import { TERRAIN_DEFS } from "./content";
import type { Coord, Terrain, Tile } from "./types";

export interface GeneratedMap {
  width: number;
  height: number;
  tiles: Tile[];
  /** One fair starting position per player, in player order. */
  starts: Coord[];
}

export function mapSize(playerCount: number): { width: number; height: number } {
  const width = Math.min(64, 40 + 4 * Math.max(0, playerCount - 2));
  const height = Math.round(width * 0.6);
  return { width, height };
}

/** Smooth value noise on a coarse random lattice, in [0, 1]. */
function makeNoise(rng: Rng, width: number, height: number, scale: number) {
  const gw = Math.ceil(width / scale) + 2;
  const gh = Math.ceil(height / scale) + 2;
  const grid = Array.from({ length: gw * gh }, () => rng());
  return (x: number, y: number): number => {
    const gx = x / scale;
    const gy = y / scale;
    const x0 = Math.floor(gx);
    const y0 = Math.floor(gy);
    const fx = gx - x0;
    const fy = gy - y0;
    const sx = fx * fx * (3 - 2 * fx);
    const sy = fy * fy * (3 - 2 * fy);
    const v00 = grid[y0 * gw + x0];
    const v10 = grid[y0 * gw + x0 + 1];
    const v01 = grid[(y0 + 1) * gw + x0];
    const v11 = grid[(y0 + 1) * gw + x0 + 1];
    return (v00 * (1 - sx) + v10 * sx) * (1 - sy) + (v01 * (1 - sx) + v11 * sx) * sy;
  };
}

function percentile(sortedValues: number[], p: number): number {
  return sortedValues[Math.min(sortedValues.length - 1, Math.floor(p * sortedValues.length))];
}

export function generateMap(playerCount: number, seed: number): GeneratedMap {
  const rng = mulberry32(seed);
  const { width, height } = mapSize(playerCount);
  const idx = (col: number, row: number) => row * width + col;

  const coarse = makeNoise(rng, width, height, 9);
  const fine = makeNoise(rng, width, height, 4);
  const moistureNoise = makeNoise(rng, width, height, 7);
  const forestNoise = makeNoise(rng, width, height, 3);

  // Elevation = noise blended with a radial falloff toward the map edges,
  // which pushes the landmass to the middle and guarantees ocean borders.
  const elevation = new Float64Array(width * height);
  for (let row = 0; row < height; row++) {
    for (let col = 0; col < width; col++) {
      const nx = (col / (width - 1)) * 2 - 1;
      const ny = (row / (height - 1)) * 2 - 1;
      const radial = 1 - Math.sqrt(nx * nx + ny * ny) / Math.SQRT2;
      const noise = coarse(col, row) * 0.65 + fine(col, row) * 0.35;
      elevation[idx(col, row)] = noise * 0.55 + radial * 0.45;
    }
  }

  const sorted = Array.from(elevation).sort((a, b) => a - b);
  const seaLevel = percentile(sorted, 0.58); // ~42% land
  const hillLevel = percentile(sorted, 0.88);
  const mountainLevel = percentile(sorted, 0.965);

  const tiles: Tile[] = new Array(width * height);
  for (let row = 0; row < height; row++) {
    for (let col = 0; col < width; col++) {
      const i = idx(col, row);
      const onEdge = col === 0 || row === 0 || col === width - 1 || row === height - 1;
      let terrain: Terrain;
      if (onEdge || elevation[i] < seaLevel) {
        terrain = "ocean";
      } else if (elevation[i] >= mountainLevel) {
        terrain = "mountain";
      } else if (elevation[i] >= hillLevel) {
        terrain = "hills";
      } else {
        const moisture = moistureNoise(col, row);
        if (moisture < 0.32) terrain = "desert";
        else if (moisture < 0.58) terrain = "plains";
        else terrain = "grass";
        if (
          (terrain === "grass" || terrain === "plains") &&
          moisture > 0.42 &&
          forestNoise(col, row) > 0.62
        ) {
          terrain = "forest";
        }
      }
      tiles[i] = { terrain, improvement: null, ownerCity: null };
    }
  }

  // Ocean tiles touching land become coast.
  for (let row = 0; row < height; row++) {
    for (let col = 0; col < width; col++) {
      const i = idx(col, row);
      if (tiles[i].terrain !== "ocean") continue;
      const touchesLand = neighbors({ col, row }).some((n) => {
        if (n.col < 0 || n.row < 0 || n.col >= width || n.row >= height) return false;
        return !TERRAIN_DEFS[tiles[idx(n.col, n.row)].terrain].water;
      });
      if (touchesLand) tiles[i].terrain = "coast";
    }
  }

  const starts = pickStarts(tiles, width, height, playerCount);
  return { width, height, tiles, starts };
}

/** Largest connected passable land region, as a set of tile indices. */
function largestLandRegion(tiles: Tile[], width: number, height: number): Set<number> {
  const idx = (c: Coord) => c.row * width + c.col;
  const seen = new Set<number>();
  let best = new Set<number>();
  for (let row = 0; row < height; row++) {
    for (let col = 0; col < width; col++) {
      const start = idx({ col, row });
      if (seen.has(start) || TERRAIN_DEFS[tiles[start].terrain].moveCost === null) continue;
      const region = new Set<number>([start]);
      seen.add(start);
      const queue: Coord[] = [{ col, row }];
      while (queue.length > 0) {
        const c = queue.pop()!;
        for (const n of neighbors(c)) {
          if (n.col < 0 || n.row < 0 || n.col >= width || n.row >= height) continue;
          const i = idx(n);
          if (seen.has(i) || TERRAIN_DEFS[tiles[i].terrain].moveCost === null) continue;
          seen.add(i);
          region.add(i);
          queue.push(n);
        }
      }
      if (region.size > best.size) best = region;
    }
  }
  return best;
}

function pickStarts(tiles: Tile[], width: number, height: number, playerCount: number): Coord[] {
  const region = largestLandRegion(tiles, width, height);
  const candidates: Coord[] = [];
  for (const i of region) {
    const col = i % width;
    const row = Math.floor(i / width);
    const terrain = tiles[i].terrain;
    if (terrain !== "grass" && terrain !== "plains") continue;
    const openNeighbors = neighbors({ col, row }).filter((n) => {
      if (n.col < 0 || n.row < 0 || n.col >= width || n.row >= height) return false;
      return region.has(n.row * width + n.col);
    });
    if (openNeighbors.length >= 3) candidates.push({ col, row });
  }
  // Fall back to any region tile if the map is unusually harsh.
  if (candidates.length < playerCount) {
    for (const i of region) {
      candidates.push({ col: i % width, row: Math.floor(i / width) });
    }
  }

  // Farthest-point sampling for fair spacing. Seed with the candidate
  // farthest from the region centroid so players start spread out.
  let cx = 0;
  let cy = 0;
  for (const c of candidates) {
    cx += c.col;
    cy += c.row;
  }
  cx /= candidates.length;
  cy /= candidates.length;
  const dist2 = (a: Coord, bx: number, by: number) =>
    (a.col - bx) * (a.col - bx) + (a.row - by) * (a.row - by);

  const starts: Coord[] = [];
  let first = candidates[0];
  for (const c of candidates) {
    if (dist2(c, cx, cy) > dist2(first, cx, cy)) first = c;
  }
  starts.push(first);
  while (starts.length < playerCount) {
    let best = candidates[0];
    let bestScore = -1;
    for (const c of candidates) {
      let minD = Infinity;
      for (const s of starts) minD = Math.min(minD, dist2(c, s.col, s.row));
      if (minD > bestScore) {
        bestScore = minD;
        best = c;
      }
    }
    starts.push(best);
  }
  return starts;
}
