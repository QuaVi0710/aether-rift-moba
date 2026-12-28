import {
  computeCcDuration,
  computeMitigatedDamage,
  computeRawDamage,
  findSafeBlinkPoint,
  slideMove,
  statAtLevel,
  type ChampionConfig,
  type CrowdControlType,
  type EffectNode,
  type ItemConfig,
  type PartialStatBlock,
  type SkillConfig,
  type TeamId,
} from '@moba/shared';

export interface ActiveBuff {
  stats: PartialStatBlock;
  remainingSec: number;
}

export interface CombatUnit {
  id: string;
  team: TeamId;
  x: number;
  z: number;
  radius: number;
  alive: boolean;
  hp: number;
  maxHp: number;
  shield: number;
  shieldTimer: number;
  ad: number;
  ap: number;
  armor: number;
  mr: number;
  armorPenFlat: number;
  armorPenPercent: number;
  magicPenFlat: number;
  magicPenPercent: number;
  lifesteal: number;
  omnivamp: number;
  tenacity: number;
  stunTimer: number;
  rootTimer: number;
  silenceTimer: number;
  slowTimer: number;
  slowMagnitude: number;
  buffs: ActiveBuff[];
}

export interface ComputedStats {
  maxHp: number;
  maxResource: number;
  ad: number;
  ap: number;
  armor: number;
  mr: number;
  attackSpeed: number;
  critChance: number;
  critDamage: number;
  abilityHaste: number;
  moveSpeed: number;
  lifesteal: number;
  omnivamp: number;
  armorPenFlat: number;
  armorPenPercent: number;
  magicPenFlat: number;
  magicPenPercent: number;
  tenacity: number;
}

export interface SpawnedProjectileCmd {
  casterId: string;
  team: TeamId;
  x: number;
  z: number;
  dirX: number;
  dirZ: number;
  speed: number;
  range: number;
  radius: number;
  color: string;
  effects: EffectNode[];
  rank: number;
}

export interface SpawnedZoneCmd {
  casterId: string;
  team: TeamId;
  x: number;
  z: number;
  radius: number;
  durationSec: number;
  pulseIntervalSec: number;
  color: string;
  effects: EffectNode[];
  rank: number;
}

export interface CombatEvent {
  kind: 'DAMAGE' | 'HEAL' | 'SHIELD' | 'CC' | 'DASH' | 'KILL';
  sourceId: string;
  targetId: string;
  amount?: number;
  damageType?: 'PHYSICAL' | 'MAGIC' | 'TRUE';
  ccType?: CrowdControlType;
  x: number;
  z: number;
}

export interface AbilityCastResult {
  events: CombatEvent[];
  projectiles: SpawnedProjectileCmd[];
  zones: SpawnedZoneCmd[];
}

/** Recompute full derived stats from Champion base + level + equipped items (deduping unique passives) + active buffs. */
export function computeUnitStats(
  champ: ChampionConfig,
  level: number,
  equippedItems: ItemConfig[],
  activeBuffs: ActiveBuff[],
): ComputedStats {
  let maxHp = statAtLevel(champ.baseHp, champ.hpPerLevel, level);
  let maxResource = statAtLevel(champ.baseResource, champ.resourcePerLevel, level);
  let ad = statAtLevel(champ.baseAd, champ.adPerLevel, level);
  let ap = 0;
  let armor = statAtLevel(champ.baseArmor, champ.armorPerLevel, level);
  let mr = statAtLevel(champ.baseMr, champ.mrPerLevel, level);
  let bonusAs = (level - 1) * champ.attackSpeedPerLevel;
  let critChance = 0;
  let critDamage = 0;
  let abilityHaste = 0;
  let flatMs = champ.moveSpeed;
  let pctMs = 0;
  let lifesteal = 0;
  let omnivamp = 0;
  let armorPenFlat = 0;
  let armorPenPercent = 0;
  let magicPenFlat = 0;
  let magicPenPercent = 0;
  let tenacity = 0;

  const applyBlock = (s: PartialStatBlock) => {
    maxHp += s.hp ?? 0;
    maxResource += s.resource ?? 0;
    ad += s.ad ?? 0;
    ap += s.ap ?? 0;
    armor += s.armor ?? 0;
    mr += s.mr ?? 0;
    bonusAs += s.attackSpeed ?? 0;
    critChance += s.critChance ?? 0;
    critDamage += s.critDamage ?? 0;
    abilityHaste += s.abilityHaste ?? 0;
    flatMs += s.moveSpeed ?? 0;
    pctMs += s.moveSpeedPercent ?? 0;
    lifesteal += s.lifesteal ?? 0;
    omnivamp += s.omnivamp ?? 0;
    armorPenFlat += s.armorPenFlat ?? 0;
    armorPenPercent = Math.max(armorPenPercent, s.armorPenPercent ?? 0);
    magicPenFlat += s.magicPenFlat ?? 0;
    magicPenPercent = Math.max(magicPenPercent, s.magicPenPercent ?? 0);
    tenacity = 1 - (1 - tenacity) * (1 - (s.tenacity ?? 0));
  };

  const seenPassives = new Set<string>();
  for (const item of equippedItems) {
    applyBlock(item.stats);
    if (item.uniquePassiveName && seenPassives.has(item.uniquePassiveName)) continue;
    if (item.uniquePassiveName) seenPassives.add(item.uniquePassiveName);
    for (const ef of item.passiveEffects) {
      if (ef.type === 'STAT_MODIFIER') applyBlock(ef.stats);
    }
  }

  for (const buff of activeBuffs) {
    applyBlock(buff.stats);
  }

  return {
    maxHp: Math.round(maxHp),
    maxResource: Math.round(maxResource),
    ad: Math.round(ad * 10) / 10,
    ap: Math.round(ap * 10) / 10,
    armor: Math.round(armor * 10) / 10,
    mr: Math.round(mr * 10) / 10,
    attackSpeed: Math.min(2.5, champ.baseAttackSpeed * (1 + Math.max(0, bonusAs))),
    critChance: Math.min(1, Math.max(0, critChance)),
    critDamage,
    abilityHaste: Math.max(0, abilityHaste),
    moveSpeed: Math.round(flatMs * (1 + pctMs)),
    lifesteal: Math.min(1, lifesteal),
    omnivamp: Math.min(1, omnivamp),
    armorPenFlat,
    armorPenPercent,
    magicPenFlat,
    magicPenPercent,
    tenacity: Math.min(0.85, tenacity),
  };
}

function rankValue(arr: number[], rank: number): number {
  const idx = Math.max(0, Math.min(arr.length - 1, rank - 1));
  return arr[idx] ?? 0;
}

/** Apply an array of modular EffectNodes from caster onto a target unit (or self). */
export function applyEffectPipeline(
  caster: CombatUnit,
  target: CombatUnit,
  effects: EffectNode[],
  rank: number,
  originX = caster.x,
  originZ = caster.z,
): CombatEvent[] {
  const events: CombatEvent[] = [];
  if (!target.alive) return events;

  for (const ef of effects) {
    if (ef.type === 'DAMAGE') {
      if (target.team === caster.team) continue;
      const raw = computeRawDamage({
        baseDamage: rankValue(ef.baseByRank, rank),
        scaling: ef.scaling,
        casterAd: caster.ad,
        casterAp: caster.ap,
        casterMaxHp: caster.maxHp,
        targetMaxHp: target.maxHp,
        targetCurrentHp: target.hp,
      });
      const pen =
        ef.damageType === 'PHYSICAL'
          ? { flatPen: caster.armorPenFlat, percentPen: caster.armorPenPercent }
          : ef.damageType === 'MAGIC'
            ? { flatPen: caster.magicPenFlat, percentPen: caster.magicPenPercent }
            : {};
      const mitigated = Math.round(computeMitigatedDamage(raw, ef.damageType, target.armor, target.mr, pen));
      let remaining = mitigated;
      if (target.shield > 0) {
        const absorbed = Math.min(target.shield, remaining);
        target.shield -= absorbed;
        remaining -= absorbed;
      }
      target.hp = Math.max(0, target.hp - remaining);

      if (caster.omnivamp > 0 && mitigated > 0 && caster.alive) {
        caster.hp = Math.min(caster.maxHp, caster.hp + Math.round(mitigated * caster.omnivamp));
      }

      events.push({
        kind: 'DAMAGE',
        sourceId: caster.id,
        targetId: target.id,
        amount: mitigated,
        damageType: ef.damageType,
        x: target.x,
        z: target.z,
      });

      if (target.hp <= 0) {
        target.alive = false;
        events.push({ kind: 'KILL', sourceId: caster.id, targetId: target.id, x: target.x, z: target.z });
      }
    } else if (ef.type === 'CROWD_CONTROL') {
      if (target.team === caster.team) continue;
      const dur = computeCcDuration(rankValue(ef.durationByRank, rank), ef.ccType, target.tenacity);
      if (ef.ccType === 'STUN' || ef.ccType === 'KNOCKUP') {
        target.stunTimer = Math.max(target.stunTimer, dur);
      } else if (ef.ccType === 'ROOT') {
        target.rootTimer = Math.max(target.rootTimer, dur);
      } else if (ef.ccType === 'SILENCE') {
        target.silenceTimer = Math.max(target.silenceTimer, dur);
      } else if (ef.ccType === 'SLOW') {
        target.slowTimer = Math.max(target.slowTimer, dur);
        target.slowMagnitude = Math.max(target.slowMagnitude, ef.magnitude ?? 0.3);
      } else if (ef.ccType === 'KNOCKBACK') {
        const dx = target.x - originX;
        const dz = target.z - originZ;
        const dist = Math.hypot(dx, dz) || 1;
        const push = ef.knockbackDistance ?? 2.5;
        const pushed = slideMove(target.x, target.z, target.x + (dx / dist) * push, target.z + (dz / dist) * push, target.radius);
        target.x = pushed.x;
        target.z = pushed.z;
        target.stunTimer = Math.max(target.stunTimer, dur);
      }
      events.push({ kind: 'CC', sourceId: caster.id, targetId: target.id, ccType: ef.ccType, x: target.x, z: target.z });
    } else if (ef.type === 'SHIELD') {
      const recipient = ef.targetSelf ? caster : target;
      if (recipient.team !== caster.team) continue;
      const amount = Math.round(
        computeRawDamage({
          baseDamage: rankValue(ef.baseByRank, rank),
          scaling: ef.scaling,
          casterAd: caster.ad,
          casterAp: caster.ap,
          casterMaxHp: caster.maxHp,
          targetMaxHp: recipient.maxHp,
          targetCurrentHp: recipient.hp,
        }),
      );
      recipient.shield = Math.max(recipient.shield, amount);
      recipient.shieldTimer = Math.max(recipient.shieldTimer, ef.durationSec);
      events.push({ kind: 'SHIELD', sourceId: caster.id, targetId: recipient.id, amount, x: recipient.x, z: recipient.z });
    } else if (ef.type === 'HEAL') {
      const recipient = ef.targetSelf ? caster : target;
      if (recipient.team !== caster.team) continue;
      const amount = Math.round(
        computeRawDamage({
          baseDamage: rankValue(ef.baseByRank, rank),
          scaling: ef.scaling,
          casterAd: caster.ad,
          casterAp: caster.ap,
          casterMaxHp: caster.maxHp,
          targetMaxHp: recipient.maxHp,
          targetCurrentHp: recipient.hp,
        }),
      );
      recipient.hp = Math.min(recipient.maxHp, recipient.hp + amount);
      events.push({ kind: 'HEAL', sourceId: caster.id, targetId: recipient.id, amount, x: recipient.x, z: recipient.z });
    } else if (ef.type === 'STAT_MODIFIER') {
      const recipient = ef.targetSelf ? caster : target;
      if (ef.durationSec > 0) {
        recipient.buffs.push({ stats: ef.stats, remainingSec: ef.durationSec });
      }
    }
  }

  return events;
}

/** Pure data-driven execution of all 8 Skill Archetypes without any champion-specific hardcoding. */
export function executeSkillCast(params: {
  caster: CombatUnit;
  skill: SkillConfig;
  rank: number;
  targetX: number;
  targetZ: number;
  targetUnit?: CombatUnit | null;
  allUnits: CombatUnit[];
}): AbilityCastResult {
  const { caster, skill, rank, targetX, targetZ, targetUnit, allUnits } = params;
  const result: AbilityCastResult = { events: [], projectiles: [], zones: [] };

  const dx = targetX - caster.x;
  const dz = targetZ - caster.z;
  const rawDist = Math.hypot(dx, dz);
  const dirX = rawDist > 0.001 ? dx / rawDist : 1;
  const dirZ = rawDist > 0.001 ? dz / rawDist : 0;
  const clampedDist = Math.min(rawDist, skill.range);
  const destX = caster.x + dirX * clampedDist;
  const destZ = caster.z + dirZ * clampedDist;

  const selfEffects = skill.effects.filter(
    (e) => (e.type === 'SHIELD' || e.type === 'HEAL' || e.type === 'STAT_MODIFIER') && e.targetSelf,
  );
  const enemyEffects = skill.effects.filter(
    (e) => e.type === 'DAMAGE' || e.type === 'CROWD_CONTROL' || !('targetSelf' in e && e.targetSelf),
  );

  switch (skill.archetype) {
    case 'SELF_BUFF': {
      result.events.push(...applyEffectPipeline(caster, caster, skill.effects, rank));
      break;
    }

    case 'DASH_BLINK': {
      const isBlink = /blink|biến|dịch chuyển|ảnh/i.test(`${skill.name} ${skill.vfx.sfxKey}`);
      const moved = isBlink
        ? findSafeBlinkPoint(destX, destZ, caster.radius)
        : slideMove(caster.x, caster.z, destX, destZ, caster.radius);
      caster.x = moved.x;
      caster.z = moved.z;
      result.events.push({ kind: 'DASH', sourceId: caster.id, targetId: caster.id, x: moved.x, z: moved.z });
      if (selfEffects.length > 0) {
        result.events.push(...applyEffectPipeline(caster, caster, selfEffects, rank));
      }
      if (enemyEffects.length > 0 && skill.radius > 0) {
        for (const u of allUnits) {
          if (!u.alive || u.team === caster.team) continue;
          if (Math.hypot(u.x - moved.x, u.z - moved.z) <= skill.radius + u.radius) {
            result.events.push(...applyEffectPipeline(caster, u, enemyEffects, rank, moved.x, moved.z));
          }
        }
      }
      break;
    }

    case 'SKILLSHOT_LINEAR': {
      result.projectiles.push({
        casterId: caster.id,
        team: caster.team,
        x: caster.x,
        z: caster.z,
        dirX,
        dirZ,
        speed: skill.projectileSpeed || 26,
        range: skill.range,
        radius: Math.max(0.7, skill.width * 0.6),
        color: skill.vfx.primaryColor,
        effects: skill.effects,
        rank,
      });
      break;
    }

    case 'SKILLSHOT_AOE': {
      const hitRadius = Math.max(1.5, skill.radius);
      result.zones.push({
        casterId: caster.id,
        team: caster.team,
        x: destX,
        z: destZ,
        radius: hitRadius,
        durationSec: 0.45,
        pulseIntervalSec: 10,
        color: skill.vfx.primaryColor,
        effects: [],
        rank,
      });
      for (const u of allUnits) {
        if (!u.alive || u.team === caster.team) continue;
        if (Math.hypot(u.x - destX, u.z - destZ) <= hitRadius + u.radius) {
          result.events.push(...applyEffectPipeline(caster, u, enemyEffects, rank, destX, destZ));
        }
      }
      break;
    }

    case 'TARGETED_UNIT': {
      const chosen =
        targetUnit && targetUnit.alive && Math.hypot(targetUnit.x - caster.x, targetUnit.z - caster.z) <= skill.range + targetUnit.radius + 1
          ? targetUnit
          : allUnits.find(
              (u) =>
                u.alive &&
                u.team !== caster.team &&
                Math.hypot(u.x - targetX, u.z - targetZ) <= 4.0 &&
                Math.hypot(u.x - caster.x, u.z - caster.z) <= skill.range + u.radius + 1,
            );
      if (chosen) {
        result.events.push(...applyEffectPipeline(caster, chosen, skill.effects, rank));
      }
      break;
    }

    case 'CONE_SWEEP': {
      const halfAngleCos = Math.cos(Math.PI / 4); // 90-degree cone
      for (const u of allUnits) {
        if (!u.alive || u.team === caster.team) continue;
        const ux = u.x - caster.x;
        const uz = u.z - caster.z;
        const dist = Math.hypot(ux, uz);
        if (dist > skill.range + u.radius || dist < 0.001) continue;
        const dot = (ux / dist) * dirX + (uz / dist) * dirZ;
        if (dot >= halfAngleCos) {
          result.events.push(...applyEffectPipeline(caster, u, enemyEffects, rank));
        }
      }
      break;
    }

    case 'CHANNEL_BEAM': {
      const halfWidth = Math.max(0.8, skill.width * 0.5);
      for (const u of allUnits) {
        if (!u.alive || u.team === caster.team) continue;
        const ux = u.x - caster.x;
        const uz = u.z - caster.z;
        const along = ux * dirX + uz * dirZ;
        if (along < 0 || along > skill.range + u.radius) continue;
        const perp = Math.abs(ux * -dirZ + uz * dirX);
        if (perp <= halfWidth + u.radius) {
          result.events.push(...applyEffectPipeline(caster, u, enemyEffects, rank));
        }
      }
      break;
    }

    case 'SUMMON_ZONE': {
      result.zones.push({
        casterId: caster.id,
        team: caster.team,
        x: destX,
        z: destZ,
        radius: Math.max(2.5, skill.radius),
        durationSec: 2.8,
        pulseIntervalSec: 0.7,
        color: skill.vfx.primaryColor,
        effects: skill.effects,
        rank,
      });
      break;
    }
  }

  return result;
}
