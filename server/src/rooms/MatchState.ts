import { schema, type SchemaType } from '@colyseus/schema';

export const PlayerSchema = schema({
  id: { type: 'string', default: '' },
  name: { type: 'string', default: 'Player' },
  team: { type: 'string', default: 'BLUE' },
  championSlug: { type: 'string', default: 'kaelen' },
  isBot: { type: 'boolean', default: false },
  botDifficulty: { type: 'string', default: '' },
  assignedLane: { type: 'string', default: 'MID' },
  spell1: { type: 'string', default: 'FLASH' },
  spell2: { type: 'string', default: 'HEAL' },
  damageDealt: { type: 'number', default: 0 },
  x: { type: 'number', default: 64 },
  z: { type: 'number', default: 64 },
  facing: { type: 'number', default: 0.785 },
  alive: { type: 'boolean', default: true },
  respawnTimer: { type: 'number', default: 0 },
  level: { type: 'number', default: 1 },
  xp: { type: 'number', default: 0 },
  xpToNext: { type: 'number', default: 280 },
  skillPoints: { type: 'number', default: 1 },
  gold: { type: 'number', default: 500 },
  kills: { type: 'number', default: 0 },
  deaths: { type: 'number', default: 0 },
  assists: { type: 'number', default: 0 },
  cs: { type: 'number', default: 0 },
  hp: { type: 'number', default: 620 },
  maxHp: { type: 'number', default: 620 },
  shield: { type: 'number', default: 0 },
  mana: { type: 'number', default: 340 },
  maxMana: { type: 'number', default: 340 },
  ad: { type: 'number', default: 66 },
  ap: { type: 'number', default: 0 },
  armor: { type: 'number', default: 36 },
  mr: { type: 'number', default: 32 },
  attackSpeed: { type: 'number', default: 0.72 },
  critChance: { type: 'number', default: 0 },
  abilityHaste: { type: 'number', default: 0 },
  moveSpeed: { type: 'number', default: 345 },
  resourceType: { type: 'string', default: 'MANA' },
  inBush: { type: 'boolean', default: false },
  recallProgress: { type: 'number', default: 0 },
  stunned: { type: 'boolean', default: false },
  rooted: { type: 'boolean', default: false },
  silenced: { type: 'boolean', default: false },
  ccRemaining: { type: 'number', default: 0 },
  ccLabel: { type: 'string', default: '' },
  rankQ: { type: 'number', default: 1 },
  rankW: { type: 'number', default: 0 },
  rankE: { type: 'number', default: 0 },
  rankR: { type: 'number', default: 0 },
  cdQ: { type: 'number', default: 0 },
  cdW: { type: 'number', default: 0 },
  cdE: { type: 'number', default: 0 },
  cdR: { type: 'number', default: 0 },
  cdD: { type: 'number', default: 0 },
  cdF: { type: 'number', default: 0 },
  wardCd: { type: 'number', default: 0 },
  blueBuffTimer: { type: 'number', default: 0 },
  redBuffTimer: { type: 'number', default: 0 },
  baronBuffTimer: { type: 'number', default: 0 },
  itemsJson: { type: 'string', default: '[]' },
});
export type PlayerSchema = SchemaType<typeof PlayerSchema>;

export const MinionSchema = schema({
  id: { type: 'string', default: '' },
  team: { type: 'string', default: 'BLUE' },
  kind: { type: 'string', default: 'MELEE' },
  lane: { type: 'string', default: 'MID' },
  x: { type: 'number', default: 0 },
  z: { type: 'number', default: 0 },
  facing: { type: 'number', default: 0 },
  hp: { type: 'number', default: 475 },
  maxHp: { type: 'number', default: 475 },
  alive: { type: 'boolean', default: true },
});
export type MinionSchema = SchemaType<typeof MinionSchema>;

export const MonsterSchema = schema({
  id: { type: 'string', default: '' },
  kind: { type: 'string', default: 'WOLVES' },
  x: { type: 'number', default: 0 },
  z: { type: 'number', default: 0 },
  hp: { type: 'number', default: 1000 },
  maxHp: { type: 'number', default: 1000 },
  alive: { type: 'boolean', default: true },
  respawnTimer: { type: 'number', default: 0 },
});
export type MonsterSchema = SchemaType<typeof MonsterSchema>;

export const TurretSchema = schema({
  id: { type: 'string', default: '' },
  team: { type: 'string', default: 'BLUE' },
  lane: { type: 'string', default: 'MID' },
  tier: { type: 'string', default: 'OUTER' },
  x: { type: 'number', default: 0 },
  z: { type: 'number', default: 0 },
  hp: { type: 'number', default: 3500 },
  maxHp: { type: 'number', default: 3500 },
  armor: { type: 'number', default: 50 },
  attackRange: { type: 'number', default: 10.5 },
  alive: { type: 'boolean', default: true },
  targetId: { type: 'string', default: '' },
});
export type TurretSchema = SchemaType<typeof TurretSchema>;

export const InhibitorSchema = schema({
  id: { type: 'string', default: '' },
  team: { type: 'string', default: 'BLUE' },
  lane: { type: 'string', default: 'MID' },
  x: { type: 'number', default: 0 },
  z: { type: 'number', default: 0 },
  hp: { type: 'number', default: 4000 },
  maxHp: { type: 'number', default: 4000 },
  alive: { type: 'boolean', default: true },
  respawnTimer: { type: 'number', default: 0 },
});
export type InhibitorSchema = SchemaType<typeof InhibitorSchema>;

export const NexusSchema = schema({
  team: { type: 'string', default: 'BLUE' },
  x: { type: 'number', default: 16 },
  z: { type: 'number', default: 16 },
  hp: { type: 'number', default: 5500 },
  maxHp: { type: 'number', default: 5500 },
  alive: { type: 'boolean', default: true },
});
export type NexusSchema = SchemaType<typeof NexusSchema>;

export const WardSchema = schema({
  id: { type: 'string', default: '' },
  team: { type: 'string', default: 'BLUE' },
  ownerId: { type: 'string', default: '' },
  x: { type: 'number', default: 0 },
  z: { type: 'number', default: 0 },
  remainingSec: { type: 'number', default: 90 },
});
export type WardSchema = SchemaType<typeof WardSchema>;

export const ProjectileSchema = schema({
  id: { type: 'string', default: '' },
  team: { type: 'string', default: 'BLUE' },
  kind: { type: 'string', default: 'SKILL' },
  x: { type: 'number', default: 0 },
  z: { type: 'number', default: 0 },
  color: { type: 'string', default: '#38bdf8' },
  radius: { type: 'number', default: 0.8 },
});
export type ProjectileSchema = SchemaType<typeof ProjectileSchema>;

export const ZoneSchema = schema({
  id: { type: 'string', default: '' },
  team: { type: 'string', default: 'BLUE' },
  x: { type: 'number', default: 0 },
  z: { type: 'number', default: 0 },
  radius: { type: 'number', default: 3.5 },
  color: { type: 'string', default: '#fbbf24' },
});
export type ZoneSchema = SchemaType<typeof ZoneSchema>;

export const ScoreboardEntrySchema = schema({
  id: { type: 'string', default: '' },
  name: { type: 'string', default: 'Player' },
  team: { type: 'string', default: 'BLUE' },
  championSlug: { type: 'string', default: 'kaelen' },
  isBot: { type: 'boolean', default: false },
  level: { type: 'number', default: 1 },
  kills: { type: 'number', default: 0 },
  deaths: { type: 'number', default: 0 },
  assists: { type: 'number', default: 0 },
  cs: { type: 'number', default: 0 },
  gold: { type: 'number', default: 500 },
  alive: { type: 'boolean', default: true },
  respawnTimer: { type: 'number', default: 0 },
  spell1: { type: 'string', default: 'FLASH' },
  spell2: { type: 'string', default: 'HEAL' },
  itemsJson: { type: 'string', default: '[]' },
  damageDealt: { type: 'number', default: 0 },
});
export type ScoreboardEntrySchema = SchemaType<typeof ScoreboardEntrySchema>;

export const MatchState = schema({
  configVersion: { type: 'number', default: 1 },
  matchTimeSec: { type: 'number', default: 0 },
  winnerTeam: { type: 'string', default: '' },
  blueKills: { type: 'number', default: 0 },
  redKills: { type: 'number', default: 0 },
  blueDragons: { type: 'number', default: 0 },
  redDragons: { type: 'number', default: 0 },
  // Always-visible 10-player scoreboard (NO coordinates — Fog of War remains 100% secure!)
  scoreboard: { map: ScoreboardEntrySchema },
  // True server-side Fog of War via Colyseus v3 StateView
  players: { map: PlayerSchema, view: true },
  minions: { map: MinionSchema, view: true },
  monsters: { map: MonsterSchema, view: true },
  wards: { map: WardSchema, view: true },
  turrets: { map: TurretSchema },
  inhibitors: { map: InhibitorSchema },
  nexuses: { map: NexusSchema },
  projectiles: { map: ProjectileSchema },
  zones: { map: ZoneSchema },
});
export type MatchState = SchemaType<typeof MatchState>;
