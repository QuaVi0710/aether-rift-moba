export const GAME_CONSTANTS = {
  /** World map size in units (1 unit = 100 LoL units; 150x150 = 15,000x15,000 Rift) */
  MAP_SIZE: 150,
  SERVER_TICK_RATE: 30,
  SERVER_TICK_MS: 1000 / 30,
  MAX_LEVEL: 18,
  ULTIMATE_UNLOCK_LEVELS: [6, 11, 16] as const,
  BASIC_SKILL_MAX_RANK: 5,
  ULTIMATE_MAX_RANK: 3,
  MINION_WAVE_INTERVAL_SEC: 30,
  INHIBITOR_RESPAWN_SEC: 300,
  RECALL_DURATION_SEC: 8,
  FOUNTAIN_HEAL_PERCENT_PER_SEC: 0.12,
  XP_SHARE_RADIUS: 16,
  VISION_CHAMPION_RADIUS: 13.5,
  VISION_WARD_RADIUS: 9,
  STARTING_GOLD: 500,
  PASSIVE_GOLD_PER_SEC: 2.04,
  BASE_CRIT_MULTIPLIER: 1.75,
  MIN_CC_DURATION_AFTER_TENACITY: 0.3,
  MAX_ITEM_SLOTS: 6,
  TEAM_SIZE: 5,
} as const;

export const USER_ROLES = ['PLAYER', 'ADMIN'] as const;
export type UserRole = (typeof USER_ROLES)[number];

export const USER_STATUSES = ['OFFLINE', 'ONLINE', 'IN_LOBBY', 'IN_MATCH'] as const;
export type UserStatus = (typeof USER_STATUSES)[number];

export const FRIEND_STATUSES = ['PENDING', 'ACCEPTED', 'BLOCKED'] as const;
export type FriendStatus = (typeof FRIEND_STATUSES)[number];

export const TEAMS = ['BLUE', 'RED'] as const;
export type TeamId = (typeof TEAMS)[number];

export const LANES = ['TOP', 'JUNGLE', 'MID', 'BOT', 'SUPPORT'] as const;
export type LaneId = (typeof LANES)[number];

export const CHAMPION_ROLES = ['FIGHTER', 'MAGE', 'MARKSMAN', 'ASSASSIN', 'TANK', 'SUPPORT'] as const;
export type ChampionRole = (typeof CHAMPION_ROLES)[number];

export const RESOURCE_TYPES = ['MANA', 'ENERGY', 'NONE'] as const;
export type ResourceType = (typeof RESOURCE_TYPES)[number];

export const SKILL_SLOTS = ['PASSIVE', 'Q', 'W', 'E', 'R'] as const;
export type SkillSlot = (typeof SKILL_SLOTS)[number];

export const SKILL_ARCHETYPES = [
  'SKILLSHOT_LINEAR',
  'SKILLSHOT_AOE',
  'TARGETED_UNIT',
  'DASH_BLINK',
  'SELF_BUFF',
  'CONE_SWEEP',
  'CHANNEL_BEAM',
  'SUMMON_ZONE',
] as const;
export type SkillArchetype = (typeof SKILL_ARCHETYPES)[number];

export const DAMAGE_TYPES = ['PHYSICAL', 'MAGIC', 'TRUE'] as const;
export type DamageType = (typeof DAMAGE_TYPES)[number];

export const CC_TYPES = ['STUN', 'ROOT', 'SLOW', 'KNOCKUP', 'SILENCE', 'KNOCKBACK'] as const;
export type CrowdControlType = (typeof CC_TYPES)[number];

export const ITEM_TIERS = ['BASIC', 'EPIC', 'LEGENDARY', 'MYTHIC', 'CONSUMABLE', 'TRINKET'] as const;
export type ItemTier = (typeof ITEM_TIERS)[number];

export const SUMMONER_SPELLS = ['FLASH', 'IGNITE', 'HEAL', 'SMITE', 'GHOST', 'EXHAUST'] as const;
export type SummonerSpellId = (typeof SUMMONER_SPELLS)[number];

export const BOT_DIFFICULTIES = ['EASY', 'MEDIUM', 'HARD'] as const;
export type BotDifficulty = (typeof BOT_DIFFICULTIES)[number];

export const CONTROL_MODES = ['PC', 'MOBILE'] as const;
export type ControlMode = (typeof CONTROL_MODES)[number];

export const GRAPHICS_PRESETS = ['LOW', 'MEDIUM', 'HIGH', 'ULTRA'] as const;
export type GraphicsPreset = (typeof GRAPHICS_PRESETS)[number];
