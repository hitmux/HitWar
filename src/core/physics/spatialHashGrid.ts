import { SpatialIndex } from '../../../shared/math/spatialIndex';

export interface SpatialGridObject {
    pos: { x: number; y: number };
    r: number;
}

/** Uniform-grid broad phase for moving client entities. */
export class SpatialHashGrid<T extends SpatialGridObject> extends SpatialIndex<T, T> {
    constructor(_width: number, _height: number, cellSize: number = 64) {
        super(cellSize, item => item.pos, item => item.r, item => item);
    }
}
