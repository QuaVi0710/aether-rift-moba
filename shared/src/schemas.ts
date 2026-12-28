import { z } from 'zod';
import {
  CC_TYPES,
  CHAMPION_ROLES,
  DAMAGE_TYPES,
  ITEM_TIERS,
  RESOURCE_TYPES,
  SKILL_ARCHETYPES,
  SKILL_SLOTS,
} from './constants.ts';

export const statBlockSchema = z.object({
  hp: z.number().default(0),
  resource: z.number().default(0),
  ad: z.number().default(0),
  ap: z.number().default(0),
  armor: z.number().default(0),
  mr: z.number().default(0),
  attackSpeed: z.number().default(0), // bonus ratio, e.g. 0.25 = +25%
  critChance: z.number().min(0).max(1).default(0),
  critDamage: z.number().default(0),
  abilityHaste: z.number().default(0),
  moveSpeed: z.number().default(0),
  moveSpeedPercent: z.number().default(0),
  lifesteal: z.number().min(0).max(1).default(0),
  omnivamp: z.number().min(0).max(1).default(0),
  armorPenFlat: z.number().default(0),
  armorPenPercent: z.number().min(0).max(1).default(0),
  magicPenFlat: z.number().default(0),
  magicPenPercent: z.number().min(0).max(1).default(0),
  tenacity: z.number().min(0).max(1).default(0),
});

export const partialStatBlockSchema = statBlockSchema.partial();

export const damageScalingSchema = z.object({
  adRatio: z.number().default(0),
  apRatio: z.number().default(0),
  targetMaxHpRatio: z.number().default(0),
  targetMissingHpRatio: z.number().default(0),
  casterMaxHpRatio: z.number().default(0),
});

export const damageEffectSchema = z.object({
  type: z.literal('DAMAGE'),
  damageType: z.enum(DAMAGE_TYPES),
  baseByRank: z.array(z.number().nonnegative()).min(1).max(5),
  scaling: damageScalingSchema.default({}),
});

export const crowdControlEffectSchema = z.object({
  type: z.literal('CROWD_CONTROL'),
  ccType: z.enum(CC_TYPES),
  durationByRank: z.array(z.number().positive()).min(1).max(5),
  magnitude: z.number().min(0).max(1).optional(), // e.g. 0.4 for 40% slow, or knockback units
  knockbackDistance: z.number().nonnegative().optional(),
});

export const shieldEffectSchema = z.object({
  type: z.literal('SHIELD'),
  baseByRank: z.array(z.number().nonnegative()).min(1).max(5),
  scaling: damageScalingSchema.default({}),
  durationSec: z.number().positive(),
  targetSelf: z.boolean().default(true),
});

export const healEffectSchema = z.object({
  type: z.literal('HEAL'),
  baseByRank: z.array(z.number().nonnegative()).min(1).max(5),
  scaling: damageScalingSchema.default({}),
  targetSelf: z.boolean().default(true),
});

export const statModifierEffectSchema = z.object({
  type: z.literal('STAT_MODIFIER'),
  stats: partialStatBlockSchema,
  durationSec: z.number().nonnegative(), // 0 = passive / permanent while active
  targetSelf: z.boolean().default(true),
});

export const effectNodeSchema = z.discriminatedUnion('type', [
  damageEffectSchema,
  crowdControlEffectSchema,
  shieldEffectSchema,
  healEffectSchema,
  statModifierEffectSchema,
]);

export const vfxConfigSchema = z.object({
  primaryColor: z.string().regex(/^#[0-9a-fA-F]{6}$/),
  secondaryColor: z.string().regex(/^#[0-9a-fA-F]{6}$/).default('#ffffff'),
  shape: z.enum(['ORB', 'BOLT', 'RING', 'CONE', 'BEAM', 'ZONE', 'SLASH', 'AURA']),
  radius: z.number().positive().default(1),
  particlePreset: z.enum(['SPARK', 'ARCANE', 'FLAME', 'FROST', 'VOID', 'NATURE', 'STEEL']).default('ARCANE'),
  sfxKey: z.string().min(1).default('cast_default'),
});

export const championVisualConfigSchema = z.object({
  modelPreset: z.enum(['BRUISER', 'MAGE_ROBE', 'RANGER', 'BLADE_ASSASSIN', 'COLOSSUS', 'ENCHANTER']),
  primaryColor: z.string().regex(/^#[0-9a-fA-F]{6}$/),
  secondaryColor: z.string().regex(/^#[0-9a-fA-F]{6}$/),
  emissiveColor: z.string().regex(/^#[0-9a-fA-F]{6}$/),
  scale: z.number().min(0.6).max(1.8).default(1),
  avatarKey: z.string().min(1),
});

export const skillConfigSchema = z.object({
  id: z.string().min(1).optional(),
  championId: z.string().nullable().optional(),
  slot: z.enum(SKILL_SLOTS),
  name: z.string().min(1).max(64),
  description: z.string().min(1).max(500),
  archetype: z.enum(SKILL_ARCHETYPES),
  cooldowns: z.array(z.number().nonnegative()).min(1).max(5),
  costs: z.array(z.number().nonnegative()).min(1).max(5),
  range: z.number().nonnegative(),
  radius: z.number().nonnegative().default(0),
  width: z.number().nonnegative().default(0),
  projectileSpeed: z.number().nonnegative().default(0),
  castTime: z.number().nonnegative().default(0.25),
  maxRank: z.number().int().min(1).max(5).default(5),
  effects: z.array(effectNodeSchema).min(1),
  vfx: vfxConfigSchema,
});

export const championConfigSchema = z.object({
  id: z.string().min(1).optional(),
  slug: z.string().regex(/^[a-z0-9-]+$/),
  name: z.string().min(1).max(48),
  title: z.string().min(1).max(96),
  role: z.enum(CHAMPION_ROLES),
  resourceType: z.enum(RESOURCE_TYPES),
  isPublished: z.boolean().default(true),
  baseHp: z.number().positive(),
  hpPerLevel: z.number().nonnegative(),
  baseResource: z.number().nonnegative(),
  resourcePerLevel: z.number().nonnegative(),
  baseAd: z.number().positive(),
  adPerLevel: z.number().nonnegative(),
  baseArmor: z.number().nonnegative(),
  armorPerLevel: z.number().nonnegative(),
  baseMr: z.number().nonnegative(),
  mrPerLevel: z.number().nonnegative(),
  baseAttackSpeed: z.number().positive(),
  attackSpeedPerLevel: z.number().nonnegative(),
  attackRange: z.number().positive(),
  moveSpeed: z.number().positive(),
  visual: championVisualConfigSchema,
});

export const itemConfigSchema = z.object({
  id: z.string().min(1).optional(),
  slug: z.string().regex(/^[a-z0-9-]+$/),
  name: z.string().min(1).max(64),
  description: z.string().min(1).max(500),
  tier: z.enum(ITEM_TIERS),
  totalCost: z.number().int().nonnegative(),
  isPublished: z.boolean().default(true),
  stats: partialStatBlockSchema,
  recipeIds: z.array(z.string()).default([]),
  uniquePassiveName: z.string().max(64).nullable().optional(),
  passiveEffects: z.array(effectNodeSchema).default([]),
  activeEffects: z.array(effectNodeSchema).default([]),
  activeCooldown: z.number().nonnegative().default(0),
  iconColor: z.string().regex(/^#[0-9a-fA-F]{6}$/).default('#d4af37'),
  iconKey: z.string().min(1).default('sword'),
});

export type StatBlock = z.infer<typeof statBlockSchema>;
export type PartialStatBlock = z.infer<typeof partialStatBlockSchema>;
export type DamageScaling = z.infer<typeof damageScalingSchema>;
export type EffectNode = z.infer<typeof effectNodeSchema>;
export type VfxConfig = z.infer<typeof vfxConfigSchema>;
export type ChampionVisualConfig = z.infer<typeof championVisualConfigSchema>;
export type SkillConfig = z.infer<typeof skillConfigSchema>;
export type ChampionConfig = z.infer<typeof championConfigSchema>;
export type ItemConfig = z.infer<typeof itemConfigSchema>;

export interface GameConfigSnapshot {
  version: number;
  publishedAt: string;
  champions: Array<ChampionConfig & { id: string; skills: Array<SkillConfig & { id: string }> }>;
  items: Array<ItemConfig & { id: string }>;
}
