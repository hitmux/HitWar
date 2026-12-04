import { describe, expect, it } from 'vitest';
import { QuadTree } from '../../core/physics/quadTree';
import { Vector } from '../../core/math/vector';
import { DEFAULT_TARGET_CONFIG, selectTarget, type TargetStrategy } from './targetSelection';

function building(x: number, y: number, r: number, hp: number, damage: number, ownerId = 'enemy') {
    return { pos: new Vector(x, y), r, hp, maxHp: hp, damage, clock: 1, ownerId,
        getBodyCircle: () => ({ x, y, r }) };
}

describe('target selection narrow phase', () => {
    it.each<TargetStrategy>(['nearest', 'weakest', 'threat', 'balanced'])(
        'enforces the scan radius for %s despite ancestor candidates', (strategy) => {
            const far = building(500, 500, 150, 1, 10000);
            const near = building(110, 100, 2, 100, 1);
            const friendly = building(100, 100, 2, 1, 10000, 'player');
            const tree = new QuadTree(0, 0, 1000, 1000, 1, 4);
            tree.insert(far);
            tree.insert(near);
            tree.insert(friendly);
            const query = () => tree.retrieveInRange(100, 100, 40) as (typeof near)[];
            expect(query()).toContain(far);
            const monster = { ownerId: 'player', pos: new Vector(100, 100), liveTime: 1,
                world: { getBuildingsInRange: query } };
            const config = { ...DEFAULT_TARGET_CONFIG, strategy, scanRadius: 40, updateInterval: 1 };
            expect(selectTarget(monster, config, null)).toMatchObject({ x: 110, y: 100 });
            expect(selectTarget({ ...monster, world: { getBuildingsInRange: () => [far, friendly] } }, config, null)).toBeNull();
            const edge = building(140, 100, 1, 100, 1);
            expect(selectTarget({ ...monster, world: { getBuildingsInRange: () => [edge] } }, config, null)).toMatchObject({ x: 140, y: 100 });
        }
    );
});
