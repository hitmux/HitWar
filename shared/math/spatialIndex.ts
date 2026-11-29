/** Incremental uniform-grid broad phase shared by client and server. */
interface Entry<T> {
  item: T;
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  stamp: number;
}

export class SpatialIndex<T, K> {
  private readonly rows = new Map<number, Map<number, Set<Entry<T>>>>();
  private readonly entries = new Map<K, Entry<T>>();
  private readonly inverse: number;
  private readonly position: (item: T) => { x: number; y: number };
  private readonly radius: (item: T) => number;
  private readonly key: (item: T) => K;
  private stamp = 0;

  constructor(cellSize: number, position: (item: T) => { x: number; y: number }, radius: (item: T) => number, key: (item: T) => K) {
    if (!Number.isFinite(cellSize) || cellSize <= 0) throw new RangeError('Invalid spatial cell size');
    this.inverse = 1 / cellSize;
    this.position = position;
    this.radius = radius;
    this.key = key;
  }

  insert(item: T): void { this.update(item); }

  update(item: T): void {
    const p = this.position(item);
    const r = this.radius(item);
    const minX = Math.floor((p.x - r) * this.inverse);
    const maxX = Math.floor((p.x + r) * this.inverse);
    const minY = Math.floor((p.y - r) * this.inverse);
    const maxY = Math.floor((p.y + r) * this.inverse);
    const key = this.key(item);
    let e = this.entries.get(key);
    if (!e) {
      e = { item, minX, maxX, minY, maxY, stamp: 0 };
      this.entries.set(key, e);
      for (let y = minY; y <= maxY; y++) {
        for (let x = minX; x <= maxX; x++) this.addCell(x, y, e);
      }
      return;
    }
    e.item = item;
    if (e.minX === minX && e.maxX === maxX && e.minY === minY && e.maxY === maxY) return;
    for (let y = e.minY; y <= e.maxY; y++) {
      for (let x = e.minX; x <= e.maxX; x++) {
        if (x < minX || x > maxX || y < minY || y > maxY) this.removeCell(x, y, e);
      }
    }
    for (let y = minY; y <= maxY; y++) {
      for (let x = minX; x <= maxX; x++) {
        if (x < e.minX || x > e.maxX || y < e.minY || y > e.maxY) this.addCell(x, y, e);
      }
    }
    e.minX = minX;
    e.maxX = maxX;
    e.minY = minY;
    e.maxY = maxY;
  }

  /** Visit each indexed item exactly once, independently of its cell count. */
  forEach(visit: (item: T) => void): void {
    for (const entry of this.entries.values()) visit(entry.item);
  }

  updateAll(items: Iterable<T>): void {
    for (const item of items) this.update(item);
  }

  remove(item: T): void {
    const key = this.key(item);
    const e = this.entries.get(key);
    if (!e || e.item !== item) return;
    for (let y = e.minY; y <= e.maxY; y++) {
      for (let x = e.minX; x <= e.maxX; x++) this.removeCell(x, y, e);
    }
    this.entries.delete(key);
  }

  queryRange(x: number, y: number, radius: number): T[] {
    return this.queryRect(x - radius, y - radius, x + radius, y + radius);
  }

  /** Broad-phase candidates, unique and ordered by first encountered cell. */
  queryRect(minX: number, minY: number, maxX: number, maxY: number): T[] {
    const result: T[] = [];
    const x0 = Math.floor(minX * this.inverse);
    const x1 = Math.floor(maxX * this.inverse);
    const y0 = Math.floor(minY * this.inverse);
    const y1 = Math.floor(maxY * this.inverse);
    if (this.stamp === Number.MAX_SAFE_INTEGER) {
      for (const e of this.entries.values()) e.stamp = 0;
      this.stamp = 0;
    }
    const stamp = ++this.stamp;
    for (let y = y0; y <= y1; y++) {
      const row = this.rows.get(y);
      if (!row) continue;
      for (let x = x0; x <= x1; x++) {
        const bucket = row.get(x);
        if (!bucket) continue;
        for (const e of bucket) {
          if (e.stamp === stamp) continue;
          e.stamp = stamp;
          result.push(e.item);
        }
      }
    }
    return result;
  }

  clear(): void {
    this.rows.clear();
    this.entries.clear();
    this.stamp = 0;
  }

  private addCell(x: number, y: number, e: Entry<T>): void {
    let row = this.rows.get(y);
    if (!row) this.rows.set(y, row = new Map());
    let bucket = row.get(x);
    if (!bucket) row.set(x, bucket = new Set());
    bucket.add(e);
  }

  private removeCell(x: number, y: number, e: Entry<T>): void {
    const row = this.rows.get(y);
    const bucket = row?.get(x);
    if (!row || !bucket) return;
    bucket.delete(e);
    if (bucket.size === 0) row.delete(x);
    if (row.size === 0) this.rows.delete(y);
  }
}
