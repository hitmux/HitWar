import { describe, expect, it } from 'vitest';
import { SpatialIndex } from './spatialIndex.js';

describe('SpatialIndex randomized broad-phase equivalence', () => {
  it('matches a cell-bounds reference after insertion, movement, resize and removal', () => {
    let seed = 42;
    const rnd = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32);
    type Entity = { id: number; position: { x: number; y: number }; radius: number };
    const make = (id: number): Entity => ({ id, position: { x: rnd() * 6000 - 3000, y: rnd() * 4000 - 2000 }, radius: rnd() * 120 });
    const grid = new SpatialIndex<Entity, number>(64, e => e.position, e => e.radius, e => e.id);
    const live = new Map<number, Entity>();
    for (let i = 0; i < 500; i++) {
      const e = make(i);
      live.set(i, e);
      grid.insert(e);
    }
    for (let i = 0; i < 300; i++) {
      const id = Math.floor(rnd() * 500);
      let e = live.get(id);
      if (!e) {
        e = make(id);
        live.set(id, e);
        grid.insert(e);
      } else if (i % 7 === 0) {
        grid.remove(e);
        live.delete(id);
      } else {
        e.position.x += rnd() * 300 - 150;
        e.position.y += rnd() * 300 - 150;
        e.radius = rnd() * 120;
        grid.update(e);
      }
      const x = rnd() * 6000 - 3000;
      const y = rnd() * 4000 - 2000;
      const r = rnd() * 600;
      const cell = (n: number) => Math.floor(n / 64);
      const expected = [...live.values()].filter(o =>
        cell(o.position.x + o.radius) >= cell(x - r) && cell(o.position.x - o.radius) <= cell(x + r) &&
        cell(o.position.y + o.radius) >= cell(y - r) && cell(o.position.y - o.radius) <= cell(y + r)
      ).map(o => o.id).sort((a, b) => a - b);
      expect(grid.queryRange(x, y, r).map(o => o.id).sort((a, b) => a - b)).toEqual(expected);
    }
  });
});
