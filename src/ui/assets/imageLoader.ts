/**
 * Image resource loader
 */

import { resolveAssetUrl } from '../../core/assetUrl';

// Preloaded images
export const UP_LEVEL_ICON = new Image();
export const TOWER_IMG = new Image();
export const MONSTER_IMG = new Image();

/**
 * Load all game images
 * @returns Promise that resolves when all images are loaded
 */
export function loadAllImages(): Promise<void> {
    return new Promise((resolve) => {
        let loadedCount = 0;
        const totalImages = 3;

        const checkAllLoaded = () => {
            loadedCount++;
            if (loadedCount >= totalImages) {
                resolve();
            }
        };

        UP_LEVEL_ICON.onload = checkAllLoaded;
        UP_LEVEL_ICON.onerror = checkAllLoaded;
        UP_LEVEL_ICON.src = resolveAssetUrl("/icon/icon_upgrade.png");

        TOWER_IMG.onload = checkAllLoaded;
        TOWER_IMG.onerror = checkAllLoaded;
        TOWER_IMG.src = resolveAssetUrl("/towers/imgs/towers.png");

        MONSTER_IMG.onload = checkAllLoaded;
        MONSTER_IMG.onerror = checkAllLoaded;
        MONSTER_IMG.src = resolveAssetUrl("/monster/imgs/monsters.png");
    });
}
