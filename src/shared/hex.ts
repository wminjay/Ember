// Hex grid math for a rectangular map in odd-r offset coordinates
// (pointy-top hexes; odd rows are shifted half a hex to the right).

import type { Coord } from "./types";

const EVEN_ROW_NEIGHBORS: ReadonlyArray<readonly [number, number]> = [
  [1, 0], [-1, 0], [0, -1], [-1, -1], [0, 1], [-1, 1],
];
const ODD_ROW_NEIGHBORS: ReadonlyArray<readonly [number, number]> = [
  [1, 0], [-1, 0], [1, -1], [0, -1], [1, 1], [0, 1],
];

export function neighbors(c: Coord): Coord[] {
  const offsets = c.row % 2 === 0 ? EVEN_ROW_NEIGHBORS : ODD_ROW_NEIGHBORS;
  return offsets.map(([dc, dr]) => ({ col: c.col + dc, row: c.row + dr }));
}

interface Cube {
  x: number;
  y: number;
  z: number;
}

function toCube(c: Coord): Cube {
  const x = c.col - (c.row - (c.row & 1)) / 2;
  const z = c.row;
  return { x, y: -x - z, z };
}

export function hexDistance(a: Coord, b: Coord): number {
  const ca = toCube(a);
  const cb = toCube(b);
  return Math.max(Math.abs(ca.x - cb.x), Math.abs(ca.y - cb.y), Math.abs(ca.z - cb.z));
}

/** All coords within `radius` steps of `center` (including the center). */
export function tilesInRange(center: Coord, radius: number): Coord[] {
  const result: Coord[] = [];
  const cc = toCube(center);
  for (let dx = -radius; dx <= radius; dx++) {
    for (let dy = Math.max(-radius, -dx - radius); dy <= Math.min(radius, -dx + radius); dy++) {
      const x = cc.x + dx;
      const z = cc.z - dx - dy;
      const row = z;
      const col = x + (row - (row & 1)) / 2;
      result.push({ col, row });
    }
  }
  return result;
}

export function sameCoord(a: Coord, b: Coord): boolean {
  return a.col === b.col && a.row === b.row;
}

export function coordKey(c: Coord): string {
  return `${c.col},${c.row}`;
}

/** Pixel center of a hex for rendering (pointy-top). `size` = hex corner radius. */
export function hexToPixel(c: Coord, size: number): { x: number; y: number } {
  const x = size * Math.sqrt(3) * (c.col + 0.5 * (c.row & 1));
  const y = size * 1.5 * c.row;
  return { x, y };
}

/** Inverse of hexToPixel: pixel position to the containing hex coord. */
export function pixelToHex(x: number, y: number, size: number): Coord {
  // Convert to fractional axial coords, then cube-round.
  const q = ((Math.sqrt(3) / 3) * x - (1 / 3) * y) / size;
  const r = ((2 / 3) * y) / size;
  let rx = Math.round(q);
  let rz = Math.round(r);
  const ry = Math.round(-q - r);
  const dx = Math.abs(rx - q);
  const dz = Math.abs(rz - r);
  const dy = Math.abs(ry - (-q - r));
  if (dx > dy && dx > dz) rx = -ry - rz;
  else if (dz > dy) rz = -rx - ry;
  const row = rz;
  const col = rx + (row - (row & 1)) / 2;
  return { col, row };
}
