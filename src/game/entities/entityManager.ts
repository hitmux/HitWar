/**
 * EntityManager - 实体管理器
 * 负责管理游戏中所有实体的增删和查询
 */

import { Vector } from '../../core/math/vector';
import { SpatialQuerySystem, SpatialGridObject } from '../spatial';
import { EffectCircle } from '../../effects/effectCircle';
import { EffectLine } from '../../effects/effectLine';
import { Mine } from '../../systems/energy/mine';
import type { IEffect } from '../../types';
import type { VisionType } from '../../../shared/config/visionMeta';

// Fields required for territory system interaction (from CircleObject base)
export interface TerritoryCompatibleEntity {
    pos: Vector;
    gameType?: string;
    maxHp: number;
    hp: number;
    rangeR?: number;
    inValidTerritory: boolean;
    _territoryPenaltyApplied: boolean;
    _originalMaxHp: number | null;
    _originalRangeR?: number | null;
    otherHpAddAble?: boolean;
    moneyAddedAble?: boolean;
    ownerId?: string | null;
}

// 塔防实体接口
export interface TowerLike extends TerritoryCompatibleEntity {
    pos: Vector;
    r: number;
    bullets: Set<unknown>;
    isDead: () => boolean;
    goStep: () => void;
    render: (ctx: CanvasRenderingContext2D) => void;
    getBodyCircle: () => any; // Returns Circle or compatible object
    // 分离的移动和碰撞方法
    goStepMove: () => void;
    goStepCollide: () => void;
    // Rendering methods
    renderBody?: (ctx: CanvasRenderingContext2D) => void;
    renderBars?: (ctx: CanvasRenderingContext2D) => void;
    // Vision system fields (for FogOfWar)
    visionType: VisionType;
    visionLevel: number;
    radarAngle: number;
    getVisionRadius(): number;
    // Energy system fields
    getTowerLevel: () => number;
}

// 建筑实体接口
export interface BuildingLike extends TerritoryCompatibleEntity {
    pos: Vector;
    r: number;
    isDead: () => boolean;
    goStep: () => void;
    render: (ctx: CanvasRenderingContext2D) => void;
    destroy?: (skipRemoveFromBuildings?: boolean) => void;
    getBodyCircle: () => any; // Returns Circle or compatible object
    // Rendering methods
    renderStatic?: (ctx: CanvasRenderingContext2D) => void;
    renderDynamic?: (ctx: CanvasRenderingContext2D) => void;
}

// 怪物实体接口
export interface MonsterLike extends SpatialGridObject {
    pos: Vector;
    r: number;
    maxHp: number;
    hpInit: (hp: number) => void;
    addPrice: number;
    colishDamage: number;
    goStep: () => void;
    render: (ctx: CanvasRenderingContext2D) => void;
    // 分离的移动和碰撞方法
    updateState: () => void;  // 状态更新（死亡检查等）
    moveOnly: () => void;
    clashOnly: () => void;
    // 边界检查
    isOutScreen: () => boolean;
    // 上一帧位置（用于扫掠碰撞检测）
    prevX: number;
    prevY: number;
    // Multiplayer support
    ownerId?: string | null;
    destination?: Vector;
}

// 子弹实体接口
export interface BulletLike extends SpatialGridObject {
    pos: Vector;
    r: number;
    isOutScreen: () => boolean;
    goStep: () => void;
    render: (ctx: CanvasRenderingContext2D) => void;
    // 分离的移动和碰撞方法
    move: () => void;
    collide: (world: any) => void;
    // 上一帧位置（用于扫掠碰撞检测）
    prevX: number;
    prevY: number;
}


// 实体管理器需要的上下文接口
export interface EntityManagerContext {
    territory?: {
        addBuildingIncremental: (building: TerritoryCompatibleEntity) => void;
        removeBuildingIncremental: (building: TerritoryCompatibleEntity) => void;
    };
}

// 实体移除回调
export interface EntityRemovalCallbacks {
    onTowerRemoved?: () => void;
    onBuildingRemoved?: () => void;
    /** Called when a building dies, with the building as parameter */
    onBuildingDied?: (building: BuildingLike) => void;
    /** Called when a tower dies, with the tower as parameter */
    onTowerDied?: (tower: TowerLike) => void;
}

/**
 * 实体管理器
 * 管理塔、建筑、怪物、子弹、效果等所有游戏实体
 */
export class EntityManager {
    // Entity collections
    batterys: TowerLike[] = [];
    buildings: BuildingLike[] = [];
    mines: Set<Mine> = new Set();
    monsters: Set<MonsterLike> = new Set();
    effects: Set<IEffect> = new Set();
    standaloneBullets: BulletLike[] = [];
    allBullets: Set<BulletLike> = new Set();

    // Per-frame render caches
    private _monsterRenderList: MonsterLike[] = [];
    private _monsterRenderListDirty = false;

    // References
    private readonly _spatialSystem: SpatialQuerySystem;
    private readonly _context: EntityManagerContext;

    constructor(spatialSystem: SpatialQuerySystem, context: EntityManagerContext) {
        this._spatialSystem = spatialSystem;
        this._context = context;
    }

    /**
     * Add a tower to the world
     */
    addTower(tower: TowerLike): void {
        this.batterys.push(tower);
        this._spatialSystem.markBuildingQuadTreeDirty();
        // Use incremental update for territory
        if (this._context.territory) {
            this._context.territory.addBuildingIncremental(tower);
        }
    }

    /**
     * Add a monster to the world
     */
    addMonster(monster: MonsterLike): void {
        this.monsters.add(monster);
        this._monsterRenderList.push(monster);
        this._spatialSystem.insertMonster(monster);
    }

    /**
     * Remove a monster from the world
     * Uses lazy rebuild for O(1) removal instead of O(n) indexOf+splice
     */
    removeMonster(monster: MonsterLike): void {
        if (this.monsters.delete(monster)) {
            this._monsterRenderListDirty = true;
        }
        this._spatialSystem.removeMonster(monster);
    }

    /**
     * Add an effect to the world
     */
    addEffect(effect: IEffect): void {
        this.effects.add(effect);
    }

    /**
     * Add a building to the world
     */
    addBuilding(building: BuildingLike): void {
        this.buildings.push(building);
        this._spatialSystem.markBuildingQuadTreeDirty();
        // Use incremental update for territory
        if (this._context.territory) {
            this._context.territory.addBuildingIncremental(building);
        }
    }

    /**
     * Add bullet to global cache
     */
    addBullet(bullet: BulletLike): void {
        this.allBullets.add(bullet);
        this._spatialSystem.insertBullet(bullet);
    }

    /**
     * Remove bullet from global cache
     */
    removeBullet(bullet: BulletLike): void {
        this.allBullets.delete(bullet);
        this._spatialSystem.removeBullet(bullet);
    }

    /**
     * Mark moving spatial object dirty so grid can update lazily
     */
    markSpatialDirty(entity: any): void {
        if (!entity) return;
        if (this.monsters.has(entity as MonsterLike)) {
            this._spatialSystem.markEntityDirty(entity, true);
        } else if (this.allBullets.has(entity as BulletLike)) {
            this._spatialSystem.markEntityDirty(entity, false);
        }
    }

    /**
     * Get all friendly entities (buildings + towers)
     */
    getAllBuildingArr(): (TowerLike | BuildingLike)[] {
        const res: (TowerLike | BuildingLike)[] = [];
        for (const item of this.buildings) {
            res.push(item);
        }
        for (const item of this.batterys) {
            res.push(item);
        }
        return res;
    }

    /**
     * Get all friendly bullets as array
     * @deprecated Use this.allBullets instead to avoid rebuilding array
     */
    getAllBulletsToArr(): BulletLike[] {
        const res: BulletLike[] = [];
        for (const tower of this.batterys) {
            for (const b of tower.bullets) {
                res.push(b as BulletLike);
            }
        }
        for (const b of this.standaloneBullets) {
            res.push(b);
        }
        return res;
    }

    /**
     * Get monsters render list (lazy rebuild on dirty)
     */
    getMonsterRenderList(): MonsterLike[] {
        if (this._monsterRenderListDirty) {
            this._monsterRenderList.length = 0;
            for (const monster of this.monsters) {
                this._monsterRenderList.push(monster);
            }
            this._monsterRenderListDirty = false;
        }
        return this._monsterRenderList;
    }

    /**
     * Force sync monster render list from set
     */
    syncMonsterRenderListFromSet(): MonsterLike[] {
        this._monsterRenderListDirty = true;
        return this.getMonsterRenderList();
    }

    /**
     * Clean up dead/removed entities
     * Returns true if any tower or building was removed (needs quadtree rebuild)
     */
    cleanupEntities(callbacks?: EntityRemovalCallbacks): { towerRemoved: boolean; buildingRemoved: boolean } {
        let towerRemoved = false;
        let buildingRemoved = false;

        // Clear standalone bullets (in-place filter)
        let writeIdx = 0;
        for (let i = 0; i < this.standaloneBullets.length; i++) {
            const p = this.standaloneBullets[i];
            if (!p.isOutScreen()) {
                this.standaloneBullets[writeIdx++] = p;
            } else {
                this.removeBullet(p);
            }
        }
        this.standaloneBullets.length = writeIdx;

        // Clear towers (in-place filter)
        writeIdx = 0;
        for (let i = 0; i < this.batterys.length; i++) {
            const t = this.batterys[i];
            if (!t.isDead()) {
                this.batterys[writeIdx++] = t;
            } else {
                towerRemoved = true;
                // Incremental update for immediate territory response (no 100ms delay)
                this._context.territory?.removeBuildingIncremental(t);
                const e = EffectCircle.acquire(t.pos);
                e.animationFunc = e.destroyAnimation;
                this.addEffect(e as unknown as IEffect);
                // Notify about tower death
                callbacks?.onTowerDied?.(t);
            }
        }
        this.batterys.length = writeIdx;

        // Clear buildings (in-place filter)
        writeIdx = 0;
        for (let i = 0; i < this.buildings.length; i++) {
            const b = this.buildings[i];
            if (!b.isDead()) {
                this.buildings[writeIdx++] = b;
            } else {
                buildingRemoved = true;
                // Incremental update for immediate territory response (no 100ms delay)
                this._context.territory?.removeBuildingIncremental(b);
                if (b.gameType === "Mine" && b.destroy) {
                    b.destroy(true);
                }
                // Notify about building death (for base building check)
                callbacks?.onBuildingDied?.(b);
            }
        }
        this.buildings.length = writeIdx;

        // Clear monsters that are out of bounds (safety check)
        for (const m of this.monsters) {
            if (m.isOutScreen()) {
                this.removeMonster(m);
            }
        }

        // Mark spatial system dirty if needed
        if (towerRemoved || buildingRemoved) {
            this._spatialSystem.markBuildingQuadTreeDirty();
            // Territory already updated incrementally above, no need for markDirty()
            callbacks?.onTowerRemoved?.();
            callbacks?.onBuildingRemoved?.();
        }

        // Clear effects and return to object pool
        for (const e of this.effects) {
            if (!e.isPlay) {
                this.effects.delete(e);
                if (e instanceof EffectLine) {
                    EffectLine.release(e);
                } else if (e instanceof EffectCircle) {
                    EffectCircle.release(e);
                }
            }
        }

        return { towerRemoved, buildingRemoved };
    }

    /**
     * Update all entities (call goStep)
     * 使用三阶段更新：状态更新 -> 移动 -> 碰撞检测
     * 这样可以使用相对速度扫掠检测来避免高速移动的穿透问题
     */
    updateEntities(): void {
        // === 阶段0: 怪物状态更新（包括死亡检查） ===
        for (const m of this.monsters) {
            m.updateState();
        }

        // === 阶段1: 所有实体执行移动 ===
        // Tower 移动（塔自身和子弹的移动）
        for (const b of this.batterys) {
            b.goStepMove();
        }
        // Standalone bullet 移动
        for (const p of this.standaloneBullets) {
            p.move();
        }
        // Monster 移动
        for (const m of this.monsters) {
            m.moveOnly();
        }

        // Refresh moved objects before the broad phase reads their cells.
        this._spatialSystem.syncMovingEntities(this.monsters, this.allBullets);

        // === 阶段2: 所有碰撞检测 ===
        // Tower 碰撞检测（子弹碰撞和攻击逻辑）
        for (const b of this.batterys) {
            b.goStepCollide();
        }
        // Standalone bullet 碰撞检测
        for (const p of this.standaloneBullets) {
            p.collide(this._context);
        }
        // Monster 碰撞检测
        for (const m of this.monsters) {
            m.clashOnly();
        }

        // === 阶段3: 其他逻辑（建筑、矿点、效果不需要分离） ===
        // Building actions
        for (const b of this.buildings) {
            b.goStep();
        }
        // Mine actions
        for (const m of this.mines) {
            m.goStep();
        }
        // Effect steps
        for (const e of this.effects) {
            e.goStep();
        }
        // Collision effects can move entities again; keep render queries current.
        this._spatialSystem.syncMovingEntities(this.monsters, this.allBullets);
    }
}
