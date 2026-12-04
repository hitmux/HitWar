/**
 * Monster melee broad phase. Query the entire swept AABB, then retain the
 * original exact collision test, closest-structure priority and mine ordering.
 */
import type { MonsterState } from '../../schema/MonsterState.js';
import type { BuildingState } from '../../schema/BuildingState.js';
import type { MineState } from '../../schema/MineState.js';
import type { TowerState } from '../../schema/TowerState.js';
import type { MapSchema } from '@colyseus/schema';
import { sweepCollides } from '../../shared/math/circle.js';
import { isEnemy } from '../../shared/types/ownership.js';
import { MineStateType } from '../../../../shared/config/mineMeta.js';
import { SnapshotRangeIndex } from '../spatial/snapshotRangeIndex.js';

export interface MeleeResult {
  monsterId: string;
  buildingId: string;
  damage: number;
  monsterOwnerId: string;
  keepAlive?: boolean;
  targetType?: 'building' | 'tower' | 'mine';
  towerId?: string;
  mineId?: string;
}

interface StructureCandidate {
  id: string;
  ownerId: string;
  position: { x: number; y: number };
  radius: number;
  targetType: 'building' | 'tower';
}

export function processMonsterMelee(
  monsters: MapSchema<MonsterState>,
  buildings: MapSchema<BuildingState>,
  mines?: MapSchema<MineState>,
  towers?: MapSchema<TowerState>
): MeleeResult[] {
  const results: MeleeResult[] = [];
  if (monsters.size === 0) return results;

  const structures: StructureCandidate[] = [];
  buildings.forEach(building => structures.push({
    id: building.id, ownerId: building.ownerId, position: building.position,
    radius: building.radius, targetType: 'building',
  }));
  towers?.forEach(tower => structures.push({
    id: tower.id, ownerId: tower.ownerId, position: tower.position,
    radius: tower.radius, targetType: 'tower',
  }));
  const structureIndex = new SnapshotRangeIndex(structures);
  const powerMines: MineState[] = [];
  mines?.forEach(mine => {
    if (mine.mineState === MineStateType.POWER_PLANT) powerMines.push(mine);
  });
  const mineIndex = new SnapshotRangeIndex(powerMines);
  const processed = new Set<string>();

  monsters.forEach(monster => {
    if (processed.has(monster.id)) return;
    const endX = monster.position.x;
    const endY = monster.position.y;
    const moved = (monster.runtime?.liveTime ?? 0) > 0;
    const startX = moved ? monster.prevX : endX;
    const startY = moved ? monster.prevY : endY;
    const radius = monster.radius;
    const minX = Math.min(startX, endX) - radius;
    const minY = Math.min(startY, endY) - radius;
    const maxX = Math.max(startX, endX) + radius;
    const maxY = Math.max(startY, endY) + radius;
    let best: StructureCandidate | undefined;
    let bestDistanceSq = Infinity;

    for (const target of structureIndex.queryRect(minX, minY, maxX, maxY)) {
      if (!isEnemy(monster, target)) continue;
      if (!sweepCollides(startX, startY, endX, endY, radius, target.position.x, target.position.y, target.radius)) continue;
      const dx = target.position.x - startX;
      const dy = target.position.y - startY;
      const distanceSq = dx * dx + dy * dy;
      if (distanceSq < bestDistanceSq) {
        best = target;
        bestDistanceSq = distanceSq;
      }
    }

    const damage = Math.max(1, Math.floor(monster.runtime?.currentCollisionDamage ?? monster.hp * 0.5));
    if (best) {
      results.push({
        monsterId: monster.id, buildingId: best.id, damage, monsterOwnerId: monster.ownerId,
        keepAlive: monster.runtime?.keepAliveOnCollision ?? false, targetType: best.targetType,
        towerId: best.targetType === 'tower' ? best.id : undefined,
      });
      processed.add(monster.id);
      return;
    }

    for (const mine of mineIndex.queryRect(minX, minY, maxX, maxY)) {
      if (!isEnemy(monster, mine)) continue;
      if (!sweepCollides(startX, startY, endX, endY, radius, mine.position.x, mine.position.y, mine.radius)) continue;
      results.push({
        monsterId: monster.id, buildingId: mine.id, damage, monsterOwnerId: monster.ownerId,
        keepAlive: monster.runtime?.keepAliveOnCollision ?? false, targetType: 'mine', mineId: mine.id,
      });
      processed.add(monster.id);
      break;
    }
  });

  return results;
}
