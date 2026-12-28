import {
  GAME_CONSTANTS,
  computeCombineCost,
  findBushAt,
  type ItemConfig,
  type TeamId,
} from '@moba/shared';

export interface VisionSource {
  team: TeamId;
  x: number;
  z: number;
  radius: number;
}

export interface VisionTarget {
  team: TeamId | 'NEUTRAL';
  x: number;
  z: number;
  /** Units that just attacked briefly reveal themselves even from a bush. */
  revealedTimer?: number;
}

/**
 * Authoritative LoL Fog of War + Brush Stealth check.
 * - Allied units are always visible to their own team.
 * - If a non-allied unit stands inside a bush (and isn't revealed by attacking),
 *   an allied vision source (champion or ward) must stand inside the SAME bush to see it.
 */
export function isVisibleToTeam(
  target: VisionTarget,
  observerTeam: TeamId,
  visionSources: VisionSource[],
): boolean {
  if (target.team === observerTeam) return true;

  const targetBush = (target.revealedTimer ?? 0) > 0 ? null : findBushAt(target.x, target.z);

  for (const src of visionSources) {
    if (src.team !== observerTeam) continue;
    const dx = target.x - src.x;
    const dz = target.z - src.z;
    if (dx * dx + dz * dz > src.radius * src.radius) continue;

    if (targetBush) {
      const srcBush = findBushAt(src.x, src.z);
      if (srcBush?.id === targetBush.id) return true;
    } else {
      return true;
    }
  }
  return false;
}

export interface PurchaseResult {
  ok: boolean;
  error?: string;
  gold: number;
  ownedItemIds: string[];
  costPaid: number;
}

/**
 * Hierarchical LoL item crafting: recursively matches owned component items in `recipeIds`,
 * deducts their value from `totalCost`, consumes those components, and enforces the 6-slot cap.
 */
export function tryPurchaseItem(
  gold: number,
  ownedItemIds: string[],
  targetItemId: string,
  allItems: Array<ItemConfig & { id: string }>,
): PurchaseResult {
  const byId = new Map(allItems.map((it) => [it.id, it]));
  const target = byId.get(targetItemId);
  if (!target) {
    return { ok: false, error: 'Item not found', gold, ownedItemIds, costPaid: 0 };
  }

  // Work on a mutable copy of owned inventory indices to consume matching components
  const remainingIndices = new Set(ownedItemIds.map((_, idx) => idx));
  const consumedCosts: number[] = [];

  const consumeComponentTree = (compId: string) => {
    // Prefer consuming an exact owned component first
    for (const idx of remainingIndices) {
      if (ownedItemIds[idx] === compId) {
        remainingIndices.delete(idx);
        const comp = byId.get(compId);
        if (comp) consumedCosts.push(comp.totalCost);
        return;
      }
    }
    // Otherwise check sub-components recursively (e.g. owning Basic pieces of an Epic component)
    const comp = byId.get(compId);
    if (comp && comp.recipeIds.length > 0) {
      for (const subId of comp.recipeIds) {
        consumeComponentTree(subId);
      }
    }
  };

  for (const recipeCompId of target.recipeIds) {
    consumeComponentTree(recipeCompId);
  }

  const netCost = computeCombineCost(target.totalCost, consumedCosts);
  if (gold < netCost) {
    return { ok: false, error: 'Not enough gold', gold, ownedItemIds, costPaid: 0 };
  }

  const nextOwned = [...remainingIndices].map((idx) => ownedItemIds[idx]);
  if (target.tier !== 'TRINKET' && nextOwned.length >= GAME_CONSTANTS.MAX_ITEM_SLOTS) {
    return { ok: false, error: 'Inventory full (6 slots)', gold, ownedItemIds, costPaid: 0 };
  }

  if (target.tier !== 'TRINKET') {
    nextOwned.push(target.id);
  }

  return {
    ok: true,
    gold: Math.round((gold - netCost) * 10) / 10,
    ownedItemIds: nextOwned,
    costPaid: netCost,
  };
}

export function sellItemAtSlot(
  gold: number,
  ownedItemIds: string[],
  slotIndex: number,
  allItems: Array<ItemConfig & { id: string }>,
): { ok: boolean; gold: number; ownedItemIds: string[]; refund: number } {
  if (slotIndex < 0 || slotIndex >= ownedItemIds.length) {
    return { ok: false, gold, ownedItemIds, refund: 0 };
  }
  const itemId = ownedItemIds[slotIndex];
  const item = allItems.find((i) => i.id === itemId);
  const refund = item ? Math.floor(item.totalCost * 0.7) : 0;
  const next = ownedItemIds.filter((_, idx) => idx !== slotIndex);
  return { ok: true, gold: Math.round((gold + refund) * 10) / 10, ownedItemIds: next, refund };
}

/** XP required to advance from `level` to `level + 1` (LoL-style curve). */
export function xpRequiredForLevel(level: number): number {
  return 280 + (Math.max(1, level) - 1) * 100;
}
