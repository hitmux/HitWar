import { SpatialIndex } from '../../../../shared/math/spatialIndex.js';

export interface SpatialEntity {
  position: { x: number; y: number };
  radius: number;
  id: string;
}

/** Uniform-grid broad phase for server schema entities. */
export class SpatialHashGrid<T extends SpatialEntity> extends SpatialIndex<T, string> {
  constructor(_width: number, _height: number, cellSize: number = 64) {
    super(cellSize, item => item.position, item => item.radius, item => item.id);
  }
}
