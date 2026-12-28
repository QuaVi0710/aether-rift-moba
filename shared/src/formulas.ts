import { GAME_CONSTANTS, type CrowdControlType, type DamageType } from './constants.ts';
import type { DamageScaling } from './schemas.ts';

export interface PenetrationInput {
  flatReduction?: number;
  percentReduction?: number;
  percentPen?: number;
  flatPen?: number;
}

export interface RawDamageContext {
  baseDamage: number;
  scaling?: Partial<DamageScaling>;
  casterAd: number;
  casterAp: number;
  casterMaxHp: number;
  targetMaxHp: number;
  targetCurrentHp: number;
}

/** LoL stat growth by level (1..18). */
export function statAtLevel(base: number, perLevel: number, level: number): number {
  const clamped = Math.max(1, Math.min(GAME_CONSTANTS.MAX_LEVEL, Math.floor(level)));
  return base + perLevel * (clamped - 1);
}

/** LoL penetration order: flat reduction -> % reduction -> % pen -> flat pen (pen never drops defense below 0). */
export function computeEffectiveDefense(defense: number, pen: PenetrationInput = {}): number {
  let effective = defense - (pen.flatReduction ?? 0);
  if (effective > 0 && pen.percentReduction) {
    effective *= 1 - Math.min(1, Math.max(0, pen.percentReduction));
  }
  if (effective > 0 && pen.percentPen) {
    effective *= 1 - Math.min(1, Math.max(0, pen.percentPen));
  }
  if (effective > 0 && pen.flatPen) {
    effective = Math.max(0, effective - pen.flatPen);
  }
  return effective;
}

/** Standard LoL damage multiplier: 100 / (100 + Def), or 2 - 100 / (100 - Def) if Def < 0. */
export function defenseDamageMultiplier(effectiveDefense: number): number {
  if (effectiveDefense >= 0) {
    return 100 / (100 + effectiveDefense);
  }
  return 2 - 100 / (100 - effectiveDefense);
}

/** Compute raw (pre-mitigation) damage from base + modular effect scaling. */
export function computeRawDamage(ctx: RawDamageContext): number {
  const s = ctx.scaling ?? {};
  const targetMissingHp = Math.max(0, ctx.targetMaxHp - ctx.targetCurrentHp);
  return Math.max(
    0,
    ctx.baseDamage +
      (s.adRatio ?? 0) * ctx.casterAd +
      (s.apRatio ?? 0) * ctx.casterAp +
      (s.targetMaxHpRatio ?? 0) * ctx.targetMaxHp +
      (s.targetMissingHpRatio ?? 0) * targetMissingHp +
      (s.casterMaxHpRatio ?? 0) * ctx.casterMaxHp,
  );
}

/** Apply armor/MR mitigation (True damage ignores defense). */
export function computeMitigatedDamage(
  rawDamage: number,
  damageType: DamageType,
  targetArmor: number,
  targetMr: number,
  pen: PenetrationInput = {},
): number {
  if (rawDamage <= 0) return 0;
  if (damageType === 'TRUE') return rawDamage;
  const baseDef = damageType === 'PHYSICAL' ? targetArmor : targetMr;
  const effDef = computeEffectiveDefense(baseDef, pen);
  return rawDamage * defenseDamageMultiplier(effDef);
}

/** LoL Ability Haste formula: CD * 100 / (100 + AH). */
export function computeCooldown(baseCooldown: number, abilityHaste: number): number {
  if (baseCooldown <= 0) return 0;
  const haste = Math.max(0, abilityHaste);
  return (baseCooldown * 100) / (100 + haste);
}

/** Tenacity reduces CC duration except Knockup/Knockback, floored at 0.3s (or original if shorter). */
export function computeCcDuration(
  baseDuration: number,
  ccType: CrowdControlType,
  tenacity: number,
): number {
  if (baseDuration <= 0) return 0;
  if (ccType === 'KNOCKUP' || ccType === 'KNOCKBACK') return baseDuration;
  const clampedTenacity = Math.min(1, Math.max(0, tenacity));
  const reduced = baseDuration * (1 - clampedTenacity);
  return Math.max(Math.min(baseDuration, GAME_CONSTANTS.MIN_CC_DURATION_AFTER_TENACITY), reduced);
}

/** Combine cost for an item given totalCost and owned component costs (matches LoL shop discount). */
export function computeCombineCost(totalCost: number, ownedComponentCosts: number[]): number {
  const discount = ownedComponentCosts.reduce((sum, cost) => sum + Math.max(0, cost), 0);
  return Math.max(0, totalCost - discount);
}
