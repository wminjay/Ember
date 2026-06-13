import { useEffect, useRef } from "react";
import { Application, Container, Graphics, Text } from "pixi.js";
import {
  attackableTiles,
  cityAt,
  reachableTiles,
  unitAt,
  type ReachableTile,
} from "../../shared/engine";
import { CITY_SIGHT, UNIT_DEFS } from "../../shared/content";
import { coordKey, hexToPixel, pixelToHex, tilesInRange } from "../../shared/hex";
import type { Coord, GameState, Terrain, UnitType } from "../../shared/types";
import { useStore } from "./store";
import { sendAction } from "./ws";

const HEX_SIZE = 34;

const TERRAIN_COLORS: Record<Terrain, number> = {
  ocean: 0x14374f,
  coast: 0x2b6486,
  grass: 0x5b8f3d,
  plains: 0xa3a04f,
  hills: 0x8a7355,
  forest: 0x35663f,
  desert: 0xd6c386,
  mountain: 0x8f959c,
};

const UNIT_GLYPHS: Record<UnitType, string> = {
  settler: "🚩",
  worker: "🔨",
  scout: "🔭",
  warrior: "🗡️",
  archer: "🏹",
  spearman: "🔱",
  swordsman: "⚔️",
  catapult: "🪨",
};

function hexCorners(size: number): number[] {
  const pts: number[] = [];
  for (let i = 0; i < 6; i++) {
    const angle = (Math.PI / 180) * (60 * i - 30);
    pts.push(size * Math.cos(angle), size * Math.sin(angle));
  }
  return pts;
}

const CORNERS = hexCorners(HEX_SIZE - 0.75);

interface ViewDeps {
  game: GameState;
  you: string;
  code: string;
  selectedUnitId: string | null;
  selectedCityId: string | null;
}

class MapRenderer {
  readonly world = new Container();
  private readonly terrain = new Graphics();
  private readonly territory = new Graphics();
  private readonly decorations = new Graphics();
  private readonly highlights = new Graphics();
  private readonly cityLayer = new Container();
  private readonly unitLayer = new Container();
  private readonly fog = new Graphics();

  private terrainBuilt = false;
  private explored = new Set<string>();
  private exploredKey = "";
  reachable: Map<string, ReachableTile> = new Map();
  attackable = new Set<string>();

  constructor(private readonly app: Application) {
    this.world.addChild(
      this.terrain,
      this.territory,
      this.decorations,
      this.highlights,
      this.cityLayer,
      this.unitLayer,
      this.fog,
    );
    app.stage.addChild(this.world);
  }

  centerOn(c: Coord): void {
    const { x, y } = hexToPixel(c, HEX_SIZE);
    this.world.position.set(
      this.app.screen.width / 2 - x * this.world.scale.x,
      this.app.screen.height / 2 - y * this.world.scale.y,
    );
  }

  update(deps: ViewDeps): void {
    const { game } = deps;
    if (!this.terrainBuilt) {
      this.buildTerrain(game);
      this.terrainBuilt = true;
    }
    this.loadExplored(deps.code);
    const visible = this.computeVisibility(deps);
    this.drawTerritory(game, visible);
    this.drawDecorations(game);
    this.drawCities(deps, visible);
    this.drawUnits(deps, visible);
    this.drawHighlights(deps);
    this.drawFog(game, visible);
    this.saveExplored(deps.code);
  }

  private forEachTile(game: GameState, fn: (c: Coord, x: number, y: number) => void): void {
    for (let row = 0; row < game.mapHeight; row++) {
      for (let col = 0; col < game.mapWidth; col++) {
        const { x, y } = hexToPixel({ col, row }, HEX_SIZE);
        fn({ col, row }, x, y);
      }
    }
  }

  private hexAt(g: Graphics, x: number, y: number): Graphics {
    return g.poly(CORNERS.map((v, i) => (i % 2 === 0 ? v + x : v + y)));
  }

  private buildTerrain(game: GameState): void {
    const g = this.terrain;
    g.clear();
    this.forEachTile(game, (c, x, y) => {
      const terrain = game.tiles[c.row * game.mapWidth + c.col].terrain;
      this.hexAt(g, x, y).fill(TERRAIN_COLORS[terrain]).stroke({
        width: 1,
        color: 0x000000,
        alpha: 0.18,
      });
      if (terrain === "mountain") {
        g.poly([x - 12, y + 9, x, y - 12, x + 12, y + 9]).fill(0x6e747b);
        g.poly([x - 4, y - 4, x, y - 12, x + 4, y - 4]).fill(0xe8ecef);
      } else if (terrain === "forest") {
        for (const [dx, dy] of [[-8, 4], [2, -4], [8, 7]] as const) {
          g.poly([x + dx - 5, y + dy + 5, x + dx, y + dy - 7, x + dx + 5, y + dy + 5]).fill(0x224d2e);
        }
      } else if (terrain === "hills") {
        g.moveTo(x - 12, y + 4).quadraticCurveTo(x - 6, y - 6, x, y + 4).stroke({ width: 2.5, color: 0x6e5a42 });
        g.moveTo(x - 1, y + 8).quadraticCurveTo(x + 6, y - 2, x + 13, y + 8).stroke({ width: 2.5, color: 0x6e5a42 });
      }
    });
  }

  private computeVisibility(deps: ViewDeps): Set<string> {
    const { game, you } = deps;
    const visible = new Set<string>();
    const reveal = (center: Coord, range: number) => {
      for (const c of tilesInRange(center, range)) {
        if (c.col < 0 || c.row < 0 || c.col >= game.mapWidth || c.row >= game.mapHeight) continue;
        const key = coordKey(c);
        visible.add(key);
        this.explored.add(key);
      }
    };
    for (const id of Object.keys(game.units)) {
      const u = game.units[id];
      if (u.owner === you) reveal(u, UNIT_DEFS[u.type].sight);
    }
    for (const id of Object.keys(game.cities)) {
      const c = game.cities[id];
      if (c.owner === you) reveal(c, CITY_SIGHT);
    }
    return visible;
  }

  private loadExplored(code: string): void {
    if (this.exploredKey === code) return;
    this.exploredKey = code;
    try {
      const raw = localStorage.getItem(`ember-explored-${code}`);
      this.explored = new Set(raw ? (JSON.parse(raw) as string[]) : []);
    } catch {
      this.explored = new Set();
    }
  }

  private saveExplored(code: string): void {
    try {
      localStorage.setItem(`ember-explored-${code}`, JSON.stringify([...this.explored]));
    } catch {
      // Storage full or unavailable; fog memory just won't persist.
    }
  }

  private drawTerritory(game: GameState, visible: Set<string>): void {
    const g = this.territory;
    g.clear();
    this.forEachTile(game, (c, x, y) => {
      const tile = game.tiles[c.row * game.mapWidth + c.col];
      if (!tile.ownerCity) return;
      if (!visible.has(coordKey(c)) && !this.explored.has(coordKey(c))) return;
      const city = game.cities[tile.ownerCity];
      if (!city) return;
      const owner = game.players.find((p) => p.id === city.owner);
      if (!owner) return;
      this.hexAt(g, x, y).fill({ color: owner.color, alpha: 0.14 }).stroke({
        width: 1.5,
        color: owner.color,
        alpha: 0.45,
      });
    });
  }

  private drawDecorations(game: GameState): void {
    const g = this.decorations;
    g.clear();
    this.forEachTile(game, (c, x, y) => {
      const tile = game.tiles[c.row * game.mapWidth + c.col];
      if (!tile.improvement) return;
      if (tile.improvement === "farm") {
        g.rect(x - 7, y - 7, 14, 14).fill({ color: 0xf2e394, alpha: 0.85 }).stroke({ width: 1, color: 0x7a6a2f });
        g.moveTo(x - 7, y - 2).lineTo(x + 7, y - 2).stroke({ width: 1, color: 0x7a6a2f });
        g.moveTo(x - 7, y + 3).lineTo(x + 7, y + 3).stroke({ width: 1, color: 0x7a6a2f });
      } else if (tile.improvement === "mine") {
        g.poly([x - 8, y + 6, x, y - 8, x + 8, y + 6]).fill({ color: 0x4f4a45 }).stroke({ width: 1, color: 0x2b2825 });
        g.circle(x, y + 1, 2.5).fill(0xf1c40f);
      } else if (tile.improvement === "road") {
        // Connect toward neighboring roads/cities; lone roads get a dot.
        let connected = false;
        for (const n of tilesInRange(c, 1)) {
          if (coordKey(n) === coordKey(c)) continue;
          if (n.col < 0 || n.row < 0 || n.col >= game.mapWidth || n.row >= game.mapHeight) continue;
          const nt = game.tiles[n.row * game.mapWidth + n.col];
          if (nt.improvement === "road" || cityAt(game, n)) {
            const p = hexToPixel(n, HEX_SIZE);
            g.moveTo(x, y).lineTo((x + p.x) / 2, (y + p.y) / 2).stroke({ width: 4, color: 0x8d6e4b, alpha: 0.9 });
            connected = true;
          }
        }
        if (!connected) g.circle(x, y, 4).fill({ color: 0x8d6e4b, alpha: 0.9 });
      }
    });
  }

  private drawHighlights(deps: ViewDeps): void {
    const g = this.highlights;
    g.clear();
    this.reachable = new Map();
    this.attackable = new Set();
    const { game, selectedUnitId, selectedCityId } = deps;

    const selectedUnit = selectedUnitId ? game.units[selectedUnitId] : null;
    if (selectedUnit) {
      const { x, y } = hexToPixel(selectedUnit, HEX_SIZE);
      this.hexAt(g, x, y).stroke({ width: 3, color: 0xffffff, alpha: 0.95 });

      this.reachable = reachableTiles(game, selectedUnit);
      for (const t of this.reachable.values()) {
        const p = hexToPixel(t.coord, HEX_SIZE);
        this.hexAt(g, p.x, p.y).fill({ color: 0xffffff, alpha: 0.18 });
      }
      for (const c of attackableTiles(game, selectedUnit)) {
        this.attackable.add(coordKey(c));
        const p = hexToPixel(c, HEX_SIZE);
        this.hexAt(g, p.x, p.y).stroke({ width: 3, color: 0xe74c3c, alpha: 0.95 });
      }
    }

    const selectedCity = selectedCityId ? game.cities[selectedCityId] : null;
    if (selectedCity) {
      const { x, y } = hexToPixel(selectedCity, HEX_SIZE);
      this.hexAt(g, x, y).stroke({ width: 3, color: 0xffffff, alpha: 0.95 });
    }
  }

  private drawCities(deps: ViewDeps, visible: Set<string>): void {
    const { game } = deps;
    this.cityLayer.removeChildren();
    for (const id of Object.keys(game.cities)) {
      const city = game.cities[id];
      const key = coordKey(city);
      // Cities are shown once explored (they don't move).
      if (!visible.has(key) && !this.explored.has(key)) continue;
      const owner = game.players.find((p) => p.id === city.owner);
      const color = owner?.color ?? 0x888888;
      const { x, y } = hexToPixel(city, HEX_SIZE);

      const node = new Container();
      node.position.set(x, y);
      const g = new Graphics();
      g.circle(0, 2, 13).fill(color).stroke({ width: 2, color: 0xffffff, alpha: 0.85 });
      g.rect(-16, -30, 32, 14).fill({ color: 0x10151c, alpha: 0.85 });
      if (city.hp < 100) {
        g.rect(-14, 16, 28, 4).fill(0x33222a);
        g.rect(-14, 16, 28 * (city.hp / 100), 4).fill(0xe74c3c);
      }
      node.addChild(g);

      const pop = new Text({
        text: String(city.population),
        style: { fontSize: 14, fill: 0xffffff, fontWeight: "bold" },
      });
      pop.anchor.set(0.5);
      pop.position.set(0, 2);
      const name = new Text({
        text: `${city.capital ? "★ " : ""}${city.name}`,
        style: { fontSize: 10, fill: 0xf5f0e6 },
      });
      name.anchor.set(0.5);
      name.position.set(0, -23);
      node.addChild(pop, name);
      this.cityLayer.addChild(node);
    }
  }

  private drawUnits(deps: ViewDeps, visible: Set<string>): void {
    const { game, you, selectedUnitId } = deps;
    this.unitLayer.removeChildren();
    for (const id of Object.keys(game.units)) {
      const unit = game.units[id];
      if (unit.owner !== you && !visible.has(coordKey(unit))) continue;
      const owner = game.players.find((p) => p.id === unit.owner);
      const color = owner?.color ?? 0x888888;
      const { x, y } = hexToPixel(unit, HEX_SIZE);
      const inCity = cityAt(game, unit) !== undefined;

      const node = new Container();
      // Garrisoned units sit beside the city marker so both stay readable.
      node.position.set(x + (inCity ? 14 : 0), y - (inCity ? 14 : 0));

      const g = new Graphics();
      const exhausted = unit.owner === you && unit.moves <= 0;
      g.circle(0, 0, 12)
        .fill({ color, alpha: exhausted ? 0.45 : 1 })
        .stroke({
          width: unit.id === selectedUnitId ? 3 : 1.5,
          color: unit.id === selectedUnitId ? 0xffffff : 0x10151c,
          alpha: 0.95,
        });
      if (unit.hp < 100) {
        g.rect(-11, 14, 22, 3.5).fill(0x33222a);
        g.rect(-11, 14, 22 * (unit.hp / 100), 3.5).fill(0x2ecc71);
      }
      node.addChild(g);

      const glyph = new Text({ text: UNIT_GLYPHS[unit.type], style: { fontSize: 13 } });
      glyph.anchor.set(0.5);
      glyph.alpha = exhausted ? 0.6 : 1;
      node.addChild(glyph);

      if (unit.building) {
        const hammer = new Text({ text: "⏳", style: { fontSize: 10 } });
        hammer.anchor.set(0.5);
        hammer.position.set(10, -10);
        node.addChild(hammer);
      }
      this.unitLayer.addChild(node);
    }
  }

  private drawFog(game: GameState, visible: Set<string>): void {
    const g = this.fog;
    g.clear();
    this.forEachTile(game, (c, x, y) => {
      const key = coordKey(c);
      if (visible.has(key)) return;
      if (this.explored.has(key)) {
        this.hexAt(g, x, y).fill({ color: 0x05080d, alpha: 0.45 });
      } else {
        this.hexAt(g, x, y).fill({ color: 0x05080d, alpha: 1 });
      }
    });
  }
}

function handleTileClick(coord: Coord, renderer: MapRenderer): void {
  const { game, you, selectedUnitId, select } = useStore.getState();
  if (!game || !you) return;
  if (coord.col < 0 || coord.row < 0 || coord.col >= game.mapWidth || coord.row >= game.mapHeight) {
    return;
  }
  const key = coordKey(coord);

  const selectedUnit = selectedUnitId ? game.units[selectedUnitId] : null;
  if (selectedUnit && selectedUnit.owner === you) {
    if (renderer.attackable.has(key)) {
      sendAction({ type: "attack", unitId: selectedUnit.id, target: coord });
      return;
    }
    const reach = renderer.reachable.get(key);
    if (reach) {
      sendAction({ type: "moveUnit", unitId: selectedUnit.id, path: reach.path });
      return;
    }
  }

  const unit = unitAt(game, coord);
  if (unit && unit.owner === you && unit.id !== selectedUnitId) {
    select({ unitId: unit.id, cityId: null });
    return;
  }
  const city = cityAt(game, coord);
  if (city && city.owner === you) {
    select({ unitId: null, cityId: city.id });
    return;
  }
  select({ unitId: null, cityId: null });
}

export function MapCanvas() {
  const hostRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    let disposed = false;
    let app: Application | null = null;
    let unsubscribe: (() => void) | null = null;

    (async () => {
      const a = new Application();
      await a.init({
        resizeTo: host,
        background: 0x05080d,
        antialias: true,
        resolution: Math.min(window.devicePixelRatio, 2),
        autoDensity: true,
      });
      if (disposed) {
        a.destroy(true);
        return;
      }
      app = a;
      host.appendChild(a.canvas);
      const renderer = new MapRenderer(a);

      const deps = (): ViewDeps | null => {
        const s = useStore.getState();
        if (!s.game || !s.you || !s.code) return null;
        return {
          game: s.game,
          you: s.you,
          code: s.code,
          selectedUnitId: s.selectedUnitId,
          selectedCityId: s.selectedCityId,
        };
      };

      // Initial draw + camera on your starting units.
      const d = deps();
      if (d) {
        renderer.update(d);
        const yourUnit = Object.values(d.game.units).find((u) => u.owner === d.you);
        const yourCity = Object.values(d.game.cities).find((c) => c.owner === d.you);
        renderer.centerOn(yourCity ?? yourUnit ?? { col: d.game.mapWidth / 2, row: d.game.mapHeight / 2 });
      }

      let lastRev = useStore.getState().rev;
      let lastSel = "";
      unsubscribe = useStore.subscribe((s) => {
        const sel = `${s.selectedUnitId}|${s.selectedCityId}`;
        if (s.rev === lastRev && sel === lastSel) return;
        lastRev = s.rev;
        lastSel = sel;
        const dd = deps();
        if (dd) renderer.update(dd);
      });

      // Pan / click / zoom.
      let dragging = false;
      let moved = false;
      let lastX = 0;
      let lastY = 0;
      const canvas = a.canvas;

      canvas.addEventListener("pointerdown", (e) => {
        dragging = true;
        moved = false;
        lastX = e.clientX;
        lastY = e.clientY;
      });
      window.addEventListener("pointermove", (e) => {
        if (!dragging) return;
        const dx = e.clientX - lastX;
        const dy = e.clientY - lastY;
        if (Math.abs(dx) + Math.abs(dy) > 3) moved = true;
        if (moved) {
          renderer.world.x += dx;
          renderer.world.y += dy;
          lastX = e.clientX;
          lastY = e.clientY;
        }
      });
      window.addEventListener("pointerup", (e) => {
        if (!dragging) return;
        dragging = false;
        if (moved) return;
        const rect = canvas.getBoundingClientRect();
        const px = e.clientX - rect.left;
        const py = e.clientY - rect.top;
        const wx = (px - renderer.world.x) / renderer.world.scale.x;
        const wy = (py - renderer.world.y) / renderer.world.scale.y;
        handleTileClick(pixelToHex(wx, wy, HEX_SIZE), renderer);
      });
      canvas.addEventListener(
        "wheel",
        (e) => {
          e.preventDefault();
          const factor = Math.exp(-e.deltaY * 0.0012);
          const next = Math.min(2.5, Math.max(0.3, renderer.world.scale.x * factor));
          const rect = canvas.getBoundingClientRect();
          const px = e.clientX - rect.left;
          const py = e.clientY - rect.top;
          const wx = (px - renderer.world.x) / renderer.world.scale.x;
          const wy = (py - renderer.world.y) / renderer.world.scale.y;
          renderer.world.scale.set(next);
          renderer.world.position.set(px - wx * next, py - wy * next);
        },
        { passive: false },
      );
    })();

    return () => {
      disposed = true;
      unsubscribe?.();
      if (app) {
        app.destroy(true, { children: true });
        app = null;
      }
      host.replaceChildren();
    };
  }, []);

  return <div className="map-canvas" ref={hostRef} />;
}
