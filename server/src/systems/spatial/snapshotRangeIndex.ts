import { SpatialIndex } from '../../../../shared/math/spatialIndex.js';

interface Positioned {
  position: { x: number; y: number };
  radius: number;
}

/**
 * Lazily index a tick snapshot, preserving its iteration order.
 * Small snapshots use the existing linear path. Call update after movement
 * when a snapshot member changes position.
 */
export class SnapshotRangeIndex<T extends Positioned> {
  private grid: SpatialIndex<T, T> | undefined;
  private readonly order = new Map<T, number>();
  private readonly items: readonly T[];
  private readonly includeRadius: boolean;

  constructor(items: readonly T[], includeRadius = true) {
    this.items = items;
    this.includeRadius = includeRadius;
  }

  queryRange(x: number, y: number, radius: number): readonly T[] {
    return this.queryRect(x - radius, y - radius, x + radius, y + radius);
  }

  queryRect(minX: number, minY: number, maxX: number, maxY: number): readonly T[] {
    if (this.items.length < 32) return this.items;
    if (!this.grid) {
      this.grid = new SpatialIndex<T, T>(128, item => item.position, item => this.includeRadius ? item.radius : 0, item => item);
      this.items.forEach((item, i) => {
        this.order.set(item, i);
        this.grid!.insert(item);
      });
    }
    const result = this.grid.queryRect(minX, minY, maxX, maxY);
    if (result.length > 1) result.sort((a, b) => this.order.get(a)! - this.order.get(b)!);
    return result;
  }

  update(item: T): void {
    if (this.grid && this.order.has(item)) this.grid.update(item);
  }
}
