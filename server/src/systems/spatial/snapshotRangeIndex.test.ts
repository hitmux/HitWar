import { describe, expect, it } from 'vitest';
import { SnapshotRangeIndex } from './snapshotRangeIndex.js';

describe('SnapshotRangeIndex', () => {
  it('keeps the original snapshot order across cells and refreshes moved entities', () => {
    const items = Array.from({ length: 100 }, (_, i) => ({
      id: i, position: { x: i * 300, y: 0 }, radius: 5,
    }));
    items[0].position.x = 900;
    items[1].position.x = 800;
    const index = new SnapshotRangeIndex(items, false);
    expect(index.queryRange(900, 0, 120).map(e => e.id)).toEqual([0, 1, 3]);
    items[0].position.x = 5000;
    index.update(items[0]);
    expect(index.queryRange(900, 0, 120)).not.toContain(items[0]);
    expect(index.queryRange(5000, 0, 5)).toContain(items[0]);
  });

  it('retains broad phase candidates for large target radii and uses linear fallback for small snapshots', () => {
    const items = Array.from({ length: 64 }, (_, i) => ({
      id: i, position: { x: 400 + i * 300, y: 0 }, radius: 400,
    }));
    const index = new SnapshotRangeIndex(items);
    expect(index.queryRange(0, 0, 1)).toContain(items[0]);
    const small = items.slice(0, 3);
    expect(new SnapshotRangeIndex(small).queryRange(0, 0, 1)).toBe(small);
  });
});
