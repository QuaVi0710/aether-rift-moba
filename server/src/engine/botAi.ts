import {
  MAP_DATA,
  getLaneWaypoints,
  type BotDifficulty,
  type ChampionRole,
  type ItemConfig,
  type LaneId,
  type TeamId,
} from '@moba/shared';
import { tryPurchaseItem } from './mobaSystems.ts';

export interface BotEntityView {
  id: string;
  team: TeamId | 'NEUTRAL';
  x: number;
  z: number;
  hp: number;
  maxHp: number;
  alive: boolean;
}

export interface BotTurretView extends BotEntityView {
  attackRange: number;
}

export interface BotDecisionContext {
  botId: string;
  team: TeamId;
  role: ChampionRole;
  difficulty: BotDifficulty;
  assignedLane: LaneId;
  x: number;
  z: number;
  hp: number;
  maxHp: number;
  ad: number;
  gold: number;
  attackRange: number;
  ownedItemIds: string[];
  readySkills: Array<{ slot: 'Q' | 'W' | 'E' | 'R'; range: number }>;
  enemyChamps: BotEntityView[];
  alliedMinions: BotEntityView[];
  enemyMinions: BotEntityView[];
  enemyTurrets: BotTurretView[];
  enemyStructures: BotEntityView[]; // unlockable inhibitors / nexus
  aliveMonsters: BotEntityView[];
  itemCatalog: Array<ItemConfig & { id: string }>;
}

export type BotAction =
  | { type: 'BUY_ITEM'; itemId: string }
  | { type: 'RECALL' }
  | { type: 'RETREAT'; x: number; z: number }
  | { type: 'CAST_SKILL'; slot: 'Q' | 'W' | 'E' | 'R'; targetX: number; targetZ: number; targetId?: string }
  | { type: 'ATTACK'; targetId: string }
  | { type: 'MOVE'; x: number; z: number };

const ROLE_BUILD_SLUGS: Record<ChampionRole, string[]> = {
  FIGHTER: ['iron-blade', 'ruby-gem', 'pickaxe-shard', 'kindled-heart', 'aether-cleaver', 'obsidian-aegis'],
  MAGE: ['arcane-tome', 'sapphire-gem', 'lost-codex', 'blasting-core', 'crown-of-prisms', 'verdant-censer'],
  MARKSMAN: ['iron-blade', 'swift-dagger', 'aether-bow', 'pickaxe-shard', 'gale-reaver', 'infinity-edgeblade'],
  ASSASSIN: ['iron-blade', 'serrated-fang', 'pickaxe-shard', 'eclipse-stiletto', 'aether-cleaver'],
  TANK: ['steel-plate', 'ruby-gem', 'warden-mail', 'null-cloak', 'obsidian-aegis', 'aether-cleaver'],
  SUPPORT: ['arcane-tome', 'sapphire-gem', 'lost-codex', 'ruby-gem', 'verdant-censer', 'crown-of-prisms'],
};

/** Select the next affordable item along the bot's role-appropriate build order. */
export function pickNextBotItemId(
  role: ChampionRole,
  gold: number,
  ownedItemIds: string[],
  catalog: Array<ItemConfig & { id: string }>,
): string | null {
  const build = ROLE_BUILD_SLUGS[role] ?? ROLE_BUILD_SLUGS.FIGHTER;
  const bySlug = new Map(catalog.map((i) => [i.slug, i]));
  for (const slug of build) {
    const item = bySlug.get(slug);
    if (!item || ownedItemIds.includes(item.id)) continue;
    const sim = tryPurchaseItem(gold, ownedItemIds, item.id, catalog);
    if (sim.ok) return item.id;
  }
  return null;
}

function nearest(x: number, z: number, list: BotEntityView[], maxDist: number): BotEntityView | null {
  let best: BotEntityView | null = null;
  let bestD = maxDist;
  for (const e of list) {
    if (!e.alive) continue;
    const d = Math.hypot(e.x - x, e.z - z);
    if (d < bestD) {
      bestD = d;
      best = e;
    }
  }
  return best;
}

/** Pure FSM decision function for Server Bot AI (tower safety, recall, shop, last-hit, jungle, combos). */
export function decideBotAction(ctx: BotDecisionContext): BotAction {
  const fountain = MAP_DATA.fountains[ctx.team];
  const distToFountain = Math.hypot(ctx.x - fountain.x, ctx.z - fountain.z);

  // 1. Auto-buy items while in Fountain
  if (distToFountain <= fountain.radius + 3) {
    const nextItem = pickNextBotItemId(ctx.role, ctx.gold, ctx.ownedItemIds, ctx.itemCatalog);
    if (nextItem) return { type: 'BUY_ITEM', itemId: nextItem };
  }

  // 2. Strict Tower Safety: never dive or linger under an alive enemy turret without >= 2 allied minions tanking it!
  for (const t of ctx.enemyTurrets) {
    if (!t.alive) continue;
    const distToTurret = Math.hypot(ctx.x - t.x, ctx.z - t.z);
    if (distToTurret <= t.attackRange + 2.6) {
      const tankingMinions = ctx.alliedMinions.filter(
        (m) => m.alive && Math.hypot(m.x - t.x, m.z - t.z) <= t.attackRange - 0.6,
      ).length;
      if (tankingMinions < 2 || ctx.hp / Math.max(1, ctx.maxHp) < 0.45) {
        // Step directly away from turret toward allied base
        const dx = fountain.x - ctx.x;
        const dz = fountain.z - ctx.z;
        const len = Math.hypot(dx, dz) || 1;
        return { type: 'RETREAT', x: ctx.x + (dx / len) * 11, z: ctx.z + (dz / len) * 11 };
      }
    }
  }

  // 3. Low-HP Retreat & Recall
  const recallRatio = ctx.difficulty === 'HARD' ? 0.34 : ctx.difficulty === 'MEDIUM' ? 0.28 : 0.22;
  if (ctx.hp / Math.max(1, ctx.maxHp) < recallRatio && distToFountain > fountain.radius + 4) {
    const nearbyThreat = nearest(ctx.x, ctx.z, ctx.enemyChamps, 14);
    if (nearbyThreat) {
      const dx = fountain.x - ctx.x;
      const dz = fountain.z - ctx.z;
      const len = Math.hypot(dx, dz) || 1;
      return { type: 'RETREAT', x: ctx.x + (dx / len) * 12, z: ctx.z + (dz / len) * 12 };
    }
    return { type: 'RECALL' };
  }

  // 4. Trade / Combo with nearby Enemy Champion (higher skill usage on MEDIUM/HARD)
  const aggroRange = ctx.difficulty === 'HARD' ? 14 : ctx.difficulty === 'MEDIUM' ? 11.5 : 9;
  const nearChamp = nearest(ctx.x, ctx.z, ctx.enemyChamps, aggroRange);
  if (nearChamp) {
    // Check we wouldn't run under an untanked enemy turret
    const safeToEngage = !ctx.enemyTurrets.some(
      (t) =>
        t.alive &&
        Math.hypot(nearChamp.x - t.x, nearChamp.z - t.z) <= t.attackRange &&
        !ctx.alliedMinions.some((m) => m.alive && Math.hypot(m.x - t.x, m.z - t.z) <= t.attackRange),
    );
    if (safeToEngage) {
      const d = Math.hypot(nearChamp.x - ctx.x, nearChamp.z - ctx.z);
      const skillPick = ctx.readySkills.find((s) => d <= Math.max(4, s.range));
      if (skillPick && (ctx.difficulty !== 'EASY' || d < 8)) {
        return {
          type: 'CAST_SKILL',
          slot: skillPick.slot,
          targetX: nearChamp.x,
          targetZ: nearChamp.z,
          targetId: nearChamp.id,
        };
      }
      return { type: 'ATTACK', targetId: nearChamp.id };
    }
  }

  // 5. Jungle AI: clear nearest alive jungle camp
  if (ctx.assignedLane === 'JUNGLE') {
    const camp = nearest(ctx.x, ctx.z, ctx.aliveMonsters, 90);
    if (camp) {
      const d = Math.hypot(camp.x - ctx.x, camp.z - ctx.z);
      if (d <= 8) {
        const sk = ctx.readySkills.find((s) => s.slot === 'Q' || s.slot === 'E');
        if (sk) return { type: 'CAST_SKILL', slot: sk.slot, targetX: camp.x, targetZ: camp.z, targetId: camp.id };
      }
      return { type: 'ATTACK', targetId: camp.id };
    }
  }

  // 6. Lane AI: prioritize Last-Hit on low-HP enemy minion!
  const lastHitThreshold = ctx.ad * (ctx.difficulty === 'HARD' ? 1.45 : 1.25);
  const lastHitTarget = ctx.enemyMinions
    .filter((m) => m.alive && m.hp <= lastHitThreshold && Math.hypot(m.x - ctx.x, m.z - ctx.z) <= ctx.attackRange + 5)
    .sort((a, b) => a.hp - b.hp)[0];
  if (lastHitTarget) {
    return { type: 'ATTACK', targetId: lastHitTarget.id };
  }

  // 7. Attack nearby enemy minion
  const nearMinion = nearest(ctx.x, ctx.z, ctx.enemyMinions, 12);
  if (nearMinion) {
    return { type: 'ATTACK', targetId: nearMinion.id };
  }

  // 8. Push enemy Turret (only if >= 2 allied minions are tanking it!) or Inhibitor/Nexus
  const pushableTurret = ctx.enemyTurrets.find(
    (t) =>
      t.alive &&
      Math.hypot(t.x - ctx.x, t.z - ctx.z) <= 14 &&
      ctx.hp / Math.max(1, ctx.maxHp) >= 0.48 &&
      ctx.alliedMinions.filter((m) => m.alive && Math.hypot(m.x - t.x, m.z - t.z) <= t.attackRange - 0.6).length >= 2,
  );
  if (pushableTurret) {
    return { type: 'ATTACK', targetId: pushableTurret.id };
  }

  const nearStruct = nearest(ctx.x, ctx.z, ctx.enemyStructures, 15);
  if (nearStruct) {
    return { type: 'ATTACK', targetId: nearStruct.id };
  }

  // 9. Advance along assigned lane waypoints, pausing safely outside any untanked enemy turret!
  const wps = getLaneWaypoints(ctx.assignedLane, ctx.team);
  let targetWp = wps[wps.length - 1];
  for (let i = 1; i < wps.length; i++) {
    const wp = wps[i];
    const distBotToEnd = Math.hypot(wps[wps.length - 1].x - ctx.x, wps[wps.length - 1].z - ctx.z);
    const distWpToEnd = Math.hypot(wps[wps.length - 1].x - wp.x, wps[wps.length - 1].z - wp.z);
    if (distWpToEnd < distBotToEnd - 4) {
      targetWp = wp;
      break;
    }
  }

  // Clamp lane advance so bots wait for their minion wave instead of walking solo into enemy Outer Turrets
  for (const t of ctx.enemyTurrets) {
    if (!t.alive) continue;
    const tankCount = ctx.alliedMinions.filter(
      (m) => m.alive && Math.hypot(m.x - t.x, m.z - t.z) <= t.attackRange - 0.6,
    ).length;
    if (tankCount < 2 && Math.hypot(targetWp.x - t.x, targetWp.z - t.z) < t.attackRange + 4.5) {
      const dx = fountain.x - t.x;
      const dz = fountain.z - t.z;
      const len = Math.hypot(dx, dz) || 1;
      const holdDist = t.attackRange + 5.2;
      targetWp = { x: t.x + (dx / len) * holdDist, z: t.z + (dz / len) * holdDist };
      break;
    }
  }

  return { type: 'MOVE', x: targetWp.x, z: targetWp.z };
}
