import { Room, type Client } from 'colyseus';
import { StateView } from '@colyseus/schema';
import {
  GAME_CONSTANTS,
  MAP_DATA,
  computeCooldown,
  computeMitigatedDamage,
  findBushAt,
  findPath,
  findSafeBlinkPoint,
  getLaneWaypoints,
  getSpawnForTeam,
  resolveMapCollision,
  slideMove,
  type AnnouncerEventPayload,
  type BotDifficulty,
  type EffectNode,
  type GameConfigSnapshot,
  type ItemConfig,
  type JungleCampSpec,
  type LaneId,
  type SummonerSpellId,
  type TeamId,
  type Vec2,
} from '@moba/shared';
import { gameConfigService, prisma } from '../config/gameConfig.ts';
import {
  applyEffectPipeline,
  computeUnitStats,
  executeSkillCast,
  type CombatUnit,
} from '../engine/abilityEngine.ts';
import {
  isVisibleToTeam,
  sellItemAtSlot,
  tryPurchaseItem,
  xpRequiredForLevel,
  type VisionSource,
} from '../engine/mobaSystems.ts';
import { decideBotAction } from '../engine/botAi.ts';
import type { RosterEntry } from './LobbyRoom.ts';
import {
  InhibitorSchema,
  MatchState,
  MinionSchema,
  MonsterSchema,
  NexusSchema,
  PlayerSchema,
  ProjectileSchema,
  ScoreboardEntrySchema,
  TurretSchema,
  WardSchema,
  ZoneSchema,
} from './MatchState.ts';

interface PlayerRuntime {
  unit: CombatUnit;
  userId?: string;
  isBot: boolean;
  botDifficulty: BotDifficulty;
  assignedLane: LaneId;
  botThinkTimer: number;
  moveTarget: { x: number; z: number } | null;
  pathQueue: Vec2[];
  joyX: number;
  joyZ: number;
  attackTargetId: string | null;
  attackCooldown: number;
  recallElapsed: number;
  isRecalling: boolean;
  equippedItemIds: string[];
  itemCooldowns: Record<number, number>;
  revealedTimer: number;
  lastDamagedEnemyChampAt: number;
  blueBuffTimer: number;
  redBuffTimer: number;
  baronBuffTimer: number;
  killingSpree: number;
  multiKillCount: number;
  lastKillAt: number;
  recentDamagers: Map<string, number>;
}

interface MinionRuntime {
  unit: CombatUnit;
  kind: 'MELEE' | 'CASTER' | 'CANNON' | 'SUPER';
  lane: 'TOP' | 'MID' | 'BOT';
  waypoints: Array<{ x: number; z: number }>;
  wpIndex: number;
  attackRange: number;
  attackCooldown: number;
  moveSpeed: number;
  goldBounty: number;
  xpBounty: number;
}

interface MonsterRuntime {
  spec: JungleCampSpec;
  unit: CombatUnit;
  homeX: number;
  homeZ: number;
  aggroTargetId: string | null;
  attackCooldown: number;
  respawnSec: number;
  goldBounty: number;
  xpBounty: number;
}

interface TurretRuntime {
  unit: CombatUnit;
  attackCooldown: number;
  consecutiveShots: number;
  lastTargetId: string | null;
}

interface InhibitorRuntime {
  unit: CombatUnit;
  lane: 'TOP' | 'MID' | 'BOT';
  respawnTimer: number;
}

interface NexusRuntime {
  unit: CombatUnit;
}

interface ActiveProjectile {
  id: string;
  casterId: string;
  team: TeamId;
  kind: 'SKILL' | 'AUTO' | 'TURRET';
  x: number;
  z: number;
  dirX: number;
  dirZ: number;
  speed: number;
  remainingRange: number;
  radius: number;
  color: string;
  effects: EffectNode[];
  rank: number;
  homingTargetId?: string;
  directDamage?: number;
  directDamageType?: 'PHYSICAL' | 'MAGIC' | 'TRUE';
  applyRedSlow?: boolean;
}

interface ActiveZone {
  id: string;
  casterId: string;
  team: TeamId;
  x: number;
  z: number;
  radius: number;
  remainingSec: number;
  nextPulseSec: number;
  pulseIntervalSec: number;
  effects: EffectNode[];
  rank: number;
}

const TURRET_MAX_HP: Record<string, number> = {
  OUTER: 3500,
  INNER: 4000,
  INHIBITOR: 4200,
  NEXUS: 3800,
};

const MONSTER_SPECS: Record<
  JungleCampSpec['kind'],
  { hp: number; ad: number; armor: number; gold: number; xp: number; respawn: number; radius: number }
> = {
  WOLVES: { hp: 950, ad: 42, armor: 20, gold: 85, xp: 145, respawn: 60, radius: 1.2 },
  RAPTORS: { hp: 900, ad: 44, armor: 20, gold: 85, xp: 145, respawn: 60, radius: 1.2 },
  GROMP: { hp: 1150, ad: 52, armor: 24, gold: 95, xp: 160, respawn: 60, radius: 1.3 },
  KRUGS: { hp: 1100, ad: 48, armor: 28, gold: 100, xp: 160, respawn: 60, radius: 1.3 },
  BLUE_BUFF: { hp: 1850, ad: 66, armor: 30, gold: 120, xp: 210, respawn: 120, radius: 1.6 },
  RED_BUFF: { hp: 1850, ad: 70, armor: 30, gold: 120, xp: 210, respawn: 120, radius: 1.6 },
  DRAGON: { hp: 4200, ad: 105, armor: 42, gold: 200, xp: 300, respawn: 150, radius: 2.2 },
  BARON: { hp: 7800, ad: 165, armor: 65, gold: 350, xp: 500, respawn: 180, radius: 2.6 },
};

const MINION_SPECS = {
  MELEE: { hp: 475, ad: 14, armor: 5, range: 2.2, speed: 5.5, gold: 21, xp: 60, radius: 0.65 },
  CASTER: { hp: 295, ad: 24, armor: 0, range: 6.2, speed: 5.5, gold: 14, xp: 30, radius: 0.58 },
  CANNON: { hp: 880, ad: 42, armor: 15, range: 6.5, speed: 5.2, gold: 60, xp: 92, radius: 0.85 },
  SUPER: { hp: 1900, ad: 95, armor: 55, range: 2.6, speed: 5.8, gold: 60, xp: 95, radius: 1.05 },
} as const;

let seqId = 1;
const nextId = (prefix: string) => `${prefix}_${seqId++}`;

function makeBaseUnit(
  id: string,
  team: TeamId,
  x: number,
  z: number,
  radius: number,
  hp: number,
  ad: number,
  armor: number,
  mr = armor,
): CombatUnit {
  return {
    id,
    team,
    x,
    z,
    radius,
    alive: true,
    hp,
    maxHp: hp,
    shield: 0,
    shieldTimer: 0,
    ad,
    ap: 0,
    armor,
    mr,
    armorPenFlat: 0,
    armorPenPercent: 0,
    magicPenFlat: 0,
    magicPenPercent: 0,
    lifesteal: 0,
    omnivamp: 0,
    tenacity: 0,
    stunTimer: 0,
    rootTimer: 0,
    silenceTimer: 0,
    slowTimer: 0,
    slowMagnitude: 0,
    buffs: [],
  };
}

export class MatchRoom extends Room<MatchState> {
  private config!: GameConfigSnapshot;
  private matchMode = 'NORMAL_5V5';
  private roster: RosterEntry[] = [];
  private matchStartedAt = new Date();
  private elapsed = 0;
  private waveCount = 0;
  private nextWaveAt = 8.0; // Spawns at 8s so welcome + 30s-style warning + wave spawn all play cleanly
  private visionAccum = 0;
  private scoreboardAccum = 0;
  private announcerSeq = 1;
  private firstBloodTaken = false;
  private announcedWelcome = false;
  private announcedMinionWarn = false;
  private announcedMinionSpawn = false;
  private emptyDisposeTimer: NodeJS.Timeout | null = null;

  private readonly playerRun = new Map<string, PlayerRuntime>();
  private readonly minionRun = new Map<string, MinionRuntime>();
  private readonly monsterRun = new Map<string, MonsterRuntime>();
  private readonly turretRun = new Map<string, TurretRuntime>();
  private readonly inhibRun = new Map<string, InhibitorRuntime>();
  private readonly nexusRun = new Map<string, NexusRuntime>();
  private readonly projectiles: ActiveProjectile[] = [];
  private readonly zones: ActiveZone[] = [];

  onCreate(options?: { mode?: string; roster?: RosterEntry[] }) {
    this.autoDispose = false;
    this.maxClients = 10;
    this.matchMode = options?.mode ?? 'NORMAL_5V5';
    this.roster = options?.roster ?? [];
    this.matchStartedAt = new Date();
    this.config = gameConfigService.getSnapshot();
    const state = new MatchState();
    state.configVersion = this.config.version;
    this.setState(state);

    this.initStructuresAndJungle();

    // Spawn all Server Bot AI entries from Custom Lobby / Matchmaking roster
    for (const entry of this.roster) {
      if (entry.isBot) {
        this.spawnPlayerOrBot({
          id: `bot_${entry.slotIndex}_${entry.championSlug}`,
          isBot: true,
          name: entry.displayName,
          team: entry.team,
          championSlug: entry.championSlug,
          botDifficulty: entry.botDifficulty,
          assignedLane: entry.assignedLane,
          spell1: entry.spell1,
          spell2: entry.spell2,
        });
      }
    }

    this.registerMessages();
    this.setSimulationInterval(
      (deltaMs) => this.stepTick(Math.min(0.05, deltaMs / 1000)),
      GAME_CONSTANTS.SERVER_TICK_MS,
    );
  }

  private spawnPlayerOrBot(opts: {
    id: string;
    userId?: string;
    isBot: boolean;
    name: string;
    team: TeamId;
    championSlug: string;
    botDifficulty?: BotDifficulty;
    assignedLane?: LaneId;
    spell1?: SummonerSpellId;
    spell2?: SummonerSpellId;
  }): PlayerSchema {
    const champ = this.config.champions.find((c) => c.slug === opts.championSlug) ?? this.config.champions[0];
    const spawn = getSpawnForTeam(opts.team);
    const jitter = ((this.playerRun.size % 5) - 2) * 1.1;

    const p = new PlayerSchema();
    p.id = opts.id;
    p.name = opts.name.slice(0, 24);
    p.team = opts.team;
    p.championSlug = champ?.slug ?? 'kaelen';
    p.isBot = opts.isBot;
    p.botDifficulty = opts.botDifficulty ?? '';
    p.assignedLane = opts.assignedLane ?? 'MID';
    p.spell1 = opts.spell1 ?? 'FLASH';
    p.spell2 = opts.spell2 ?? 'HEAL';
    p.x = spawn.x + jitter;
    p.z = spawn.z - jitter * 0.5;
    p.facing = opts.team === 'BLUE' ? Math.PI / 4 : -Math.PI * 0.75;
    p.level = 1;
    p.xp = 0;
    p.xpToNext = xpRequiredForLevel(1);
    p.skillPoints = 1;
    p.gold = GAME_CONSTANTS.STARTING_GOLD;
    p.rankQ = 1;
    p.rankW = 0;
    p.rankE = 0;
    p.rankR = 0;

    const stats = champ
      ? computeUnitStats(champ, p.level, [], [])
      : { maxHp: 620, maxResource: 340, ad: 66, ap: 0, armor: 36, mr: 32, attackSpeed: 0.72, critChance: 0, critDamage: 0, abilityHaste: 0, moveSpeed: 345, lifesteal: 0, omnivamp: 0, armorPenFlat: 0, armorPenPercent: 0, magicPenFlat: 0, magicPenPercent: 0, tenacity: 0 };

    p.hp = stats.maxHp;
    p.maxHp = stats.maxHp;
    p.mana = stats.maxResource;
    p.maxMana = stats.maxResource;
    p.ad = stats.ad;
    p.ap = stats.ap;
    p.armor = stats.armor;
    p.mr = stats.mr;
    p.attackSpeed = Number(stats.attackSpeed.toFixed(2));
    p.critChance = stats.critChance;
    p.abilityHaste = stats.abilityHaste;
    p.moveSpeed = stats.moveSpeed;
    p.resourceType = champ?.resourceType ?? 'MANA';

    this.state.players.set(opts.id, p);
    this.syncScoreboardEntry(opts.id, p);
    const unit = makeBaseUnit(opts.id, opts.team, p.x, p.z, 1.0, p.hp, stats.ad, stats.armor, stats.mr);
    this.playerRun.set(opts.id, {
      unit,
      userId: opts.userId,
      isBot: opts.isBot,
      botDifficulty: opts.botDifficulty ?? 'MEDIUM',
      assignedLane: opts.assignedLane ?? 'MID',
      botThinkTimer: Math.random() * 0.4,
      moveTarget: null,
      pathQueue: [],
      joyX: 0,
      joyZ: 0,
      attackTargetId: null,
      attackCooldown: 0,
      recallElapsed: 0,
      isRecalling: false,
      equippedItemIds: [],
      itemCooldowns: {},
      revealedTimer: 0,
      lastDamagedEnemyChampAt: -999,
      blueBuffTimer: 0,
      redBuffTimer: 0,
      baronBuffTimer: 0,
      killingSpree: 0,
      multiKillCount: 0,
      lastKillAt: -999,
      recentDamagers: new Map(),
    });
    return p;
  }

  private emitAnnouncer(ev: Omit<AnnouncerEventPayload, 'id'>) {
    const payload: AnnouncerEventPayload = { ...ev, id: this.announcerSeq++ };
    this.broadcast('announcer_event', payload);
    this.broadcast('announcement', { text: ev.headline });
  }

  private setUnitDestination(rt: PlayerRuntime, targetX: number, targetZ: number) {
    const path = findPath(rt.unit.x, rt.unit.z, targetX, targetZ, rt.unit.radius);
    rt.pathQueue = path;
    rt.moveTarget = path[0] ?? null;
  }

  private initStructuresAndJungle() {
    // 1. All 22 Turrets
    for (const spec of MAP_DATA.turrets) {
      const maxHp = TURRET_MAX_HP[spec.tier] ?? 3500;
      const ts = new TurretSchema();
      ts.id = spec.id;
      ts.team = spec.team;
      ts.lane = spec.lane;
      ts.tier = spec.tier;
      ts.x = spec.x;
      ts.z = spec.z;
      ts.hp = maxHp;
      ts.maxHp = maxHp;
      ts.armor = 50;
      ts.attackRange = spec.attackRange;
      ts.alive = true;
      this.state.turrets.set(spec.id, ts);

      const unit = makeBaseUnit(spec.id, spec.team, spec.x, spec.z, 1.8, maxHp, 165, 50, 50);
      unit.armorPenPercent = 0.3;
      unit.tenacity = 1;
      this.turretRun.set(spec.id, { unit, attackCooldown: 0, consecutiveShots: 0, lastTargetId: null });
    }

    // 2. 6 Inhibitors
    for (const inhib of MAP_DATA.inhibitors) {
      const is = new InhibitorSchema();
      is.id = inhib.id;
      is.team = inhib.team;
      is.lane = inhib.lane;
      is.x = inhib.x;
      is.z = inhib.z;
      is.hp = 4000;
      is.maxHp = 4000;
      is.alive = true;
      this.state.inhibitors.set(inhib.id, is);

      this.inhibRun.set(inhib.id, {
        unit: makeBaseUnit(inhib.id, inhib.team, inhib.x, inhib.z, 2.1, 4000, 0, 20, 20),
        lane: inhib.lane,
        respawnTimer: 0,
      });
    }

    // 3. 2 Nexuses
    for (const team of ['BLUE', 'RED'] as const) {
      const n = MAP_DATA.nexuses[team];
      const nid = `NEXUS_${team}`;
      const ns = new NexusSchema();
      ns.team = team;
      ns.x = n.x;
      ns.z = n.z;
      ns.hp = 5500;
      ns.maxHp = 5500;
      ns.alive = true;
      this.state.nexuses.set(nid, ns);

      this.nexusRun.set(nid, {
        unit: makeBaseUnit(nid, team, n.x, n.z, 3.6, 5500, 0, 25, 25),
      });
    }

    // 4. 14 Jungle Camps (Blue/Red Buffs, Dragon, Baron, Wolves, Raptors, Gromp, Krugs)
    for (const camp of MAP_DATA.jungleCamps) {
      const stats = MONSTER_SPECS[camp.kind];
      const ms = new MonsterSchema();
      ms.id = camp.id;
      ms.kind = camp.kind;
      ms.x = camp.x;
      ms.z = camp.z;
      ms.hp = stats.hp;
      ms.maxHp = stats.hp;
      ms.alive = true;
      this.state.monsters.set(camp.id, ms);

      // Monsters use team 'RED' placeholder on CombatUnit only for enemy checks; we distinguish via monsterRun map
      const unit = makeBaseUnit(camp.id, 'RED', camp.x, camp.z, stats.radius, stats.hp, stats.ad, stats.armor, stats.armor);
      this.monsterRun.set(camp.id, {
        spec: camp,
        unit,
        homeX: camp.x,
        homeZ: camp.z,
        aggroTargetId: null,
        attackCooldown: 0,
        respawnSec: 0,
        goldBounty: stats.gold,
        xpBounty: stats.xp,
      });
    }
  }

  onJoin(
    client: Client,
    options?: {
      userId?: string;
      name?: string;
      championSlug?: string;
      team?: TeamId;
      spell1?: SummonerSpellId;
      spell2?: SummonerSpellId;
    },
  ) {
    if (this.emptyDisposeTimer) {
      clearTimeout(this.emptyDisposeTimer);
      this.emptyDisposeTimer = null;
    }
    client.view = new StateView();

    // Match joining human to their Champ Select roster entry if present
    const rosterMatch = this.roster.find(
      (r) => !r.isBot && ((options?.userId && r.userId === options.userId) || (options?.name && r.displayName === options.name)),
    );

    const blueCount = [...this.state.players.values()].filter((p) => p.team === 'BLUE').length;
    const redCount = [...this.state.players.values()].filter((p) => p.team === 'RED').length;
    const team: TeamId = rosterMatch?.team ?? options?.team ?? (blueCount <= redCount ? 'BLUE' : 'RED');

    const p = this.spawnPlayerOrBot({
      id: client.sessionId,
      userId: options?.userId ?? rosterMatch?.userId,
      isBot: false,
      name: rosterMatch?.displayName ?? options?.name ?? `Summoner_${client.sessionId.slice(0, 4)}`,
      team,
      championSlug: rosterMatch?.championSlug ?? options?.championSlug ?? this.config.champions[0]?.slug ?? 'kaelen',
      assignedLane: rosterMatch?.assignedLane ?? 'MID',
      spell1: rosterMatch?.spell1 ?? options?.spell1 ?? 'FLASH',
      spell2: rosterMatch?.spell2 ?? options?.spell2 ?? 'HEAL',
    });

    client.view.add(p);
    this.updateVisionViews();
  }

  onLeave(client: Client) {
    this.state.players.delete(client.sessionId);
    this.state.scoreboard.delete(client.sessionId);
    this.playerRun.delete(client.sessionId);
    if (this.clients.length === 0) {
      if (this.emptyDisposeTimer) clearTimeout(this.emptyDisposeTimer);
      this.emptyDisposeTimer = setTimeout(() => {
        if (this.clients.length === 0) void this.disconnect();
      }, 10000);
    }
  }

  onDispose() {
    if (this.emptyDisposeTimer) clearTimeout(this.emptyDisposeTimer);
  }

  private isUnitTargetableEnemy(attackerTeam: TeamId, targetId: string): CombatUnit | null {
    const pr = this.playerRun.get(targetId);
    if (pr && pr.unit.alive && pr.unit.team !== attackerTeam) return pr.unit;

    const mr = this.minionRun.get(targetId);
    if (mr && mr.unit.alive && mr.unit.team !== attackerTeam) return mr.unit;

    const jr = this.monsterRun.get(targetId);
    if (jr && jr.unit.alive) return jr.unit;

    const tr = this.turretRun.get(targetId);
    if (tr && tr.unit.alive && tr.unit.team !== attackerTeam) return tr.unit;

    const ir = this.inhibRun.get(targetId);
    if (ir && ir.unit.alive && ir.unit.team !== attackerTeam) {
      // Inhibitor unlocks once its lane Inhibitor Turret is destroyed
      const laneInhibTurretAlive = [...this.state.turrets.values()].some(
        (t) => t.team === ir.unit.team && t.lane === ir.lane && t.tier === 'INHIBITOR' && t.alive,
      );
      if (!laneInhibTurretAlive) return ir.unit;
    }

    const nr = this.nexusRun.get(targetId);
    if (nr && nr.unit.alive && nr.unit.team !== attackerTeam) {
      const nexusTurretAlive = [...this.state.turrets.values()].some(
        (t) => t.team === nr.unit.team && t.tier === 'NEXUS' && t.alive,
      );
      if (!nexusTurretAlive) return nr.unit;
    }

    return null;
  }

  private collectDamageableUnitsForTeam(casterTeam: TeamId): CombatUnit[] {
    const list: CombatUnit[] = [];
    for (const pr of this.playerRun.values()) if (pr.unit.alive) list.push(pr.unit);
    for (const mr of this.minionRun.values()) if (mr.unit.alive) list.push(mr.unit);
    for (const jr of this.monsterRun.values()) {
      if (jr.unit.alive) {
        // Ensure neutral monster is treated as enemy to the caster
        jr.unit.team = casterTeam === 'BLUE' ? 'RED' : 'BLUE';
        list.push(jr.unit);
      }
    }
    for (const tr of this.turretRun.values()) if (tr.unit.alive) list.push(tr.unit);
    for (const [id] of this.inhibRun.entries()) {
      const u = this.isUnitTargetableEnemy(casterTeam, id);
      if (u) list.push(u);
    }
    for (const [id] of this.nexusRun.entries()) {
      const u = this.isUnitTargetableEnemy(casterTeam, id);
      if (u) list.push(u);
    }
    return list;
  }

  private registerMessages() {
    this.onMessage('move', (client, data: { x: number; z: number }) => {
      if (this.state.winnerTeam) return;
      const rt = this.playerRun.get(client.sessionId);
      if (!rt || !rt.unit.alive || typeof data?.x !== 'number' || typeof data?.z !== 'number') return;
      rt.isRecalling = false;
      rt.recallElapsed = 0;
      rt.attackTargetId = null;
      this.setUnitDestination(rt, data.x, data.z);
    });

    this.onMessage('joystick', (client, data: { dx: number; dz: number }) => {
      if (this.state.winnerTeam) return;
      const rt = this.playerRun.get(client.sessionId);
      if (!rt || !rt.unit.alive) return;
      rt.joyX = Math.max(-1, Math.min(1, Number(data?.dx) || 0));
      rt.joyZ = Math.max(-1, Math.min(1, Number(data?.dz) || 0));
      if (Math.hypot(rt.joyX, rt.joyZ) > 0.05) {
        rt.moveTarget = null;
        rt.pathQueue = [];
        rt.isRecalling = false;
        rt.recallElapsed = 0;
      }
    });

    this.onMessage('stop', (client) => {
      const rt = this.playerRun.get(client.sessionId);
      if (!rt) return;
      rt.moveTarget = null;
      rt.pathQueue = [];
      rt.attackTargetId = null;
      rt.joyX = 0;
      rt.joyZ = 0;
      rt.isRecalling = false;
      rt.recallElapsed = 0;
    });

    this.onMessage('attack_target', (client, data: { targetId: string }) => {
      if (this.state.winnerTeam) return;
      const rt = this.playerRun.get(client.sessionId);
      if (!rt || !rt.unit.alive || typeof data?.targetId !== 'string') return;
      rt.isRecalling = false;
      rt.recallElapsed = 0;
      rt.attackTargetId = data.targetId;
    });

    this.onMessage('recall', (client) => {
      if (this.state.winnerTeam) return;
      const rt = this.playerRun.get(client.sessionId);
      if (!rt || !rt.unit.alive || rt.isRecalling) return;
      rt.moveTarget = null;
      rt.attackTargetId = null;
      rt.isRecalling = true;
      rt.recallElapsed = 0;
    });

    this.onMessage('place_ward', (client, data: { x: number; z: number }) => {
      if (this.state.winnerTeam) return;
      const p = this.state.players.get(client.sessionId);
      const rt = this.playerRun.get(client.sessionId);
      if (!p || !rt || !rt.unit.alive || p.wardCd > 0) return;

      const dx = (Number(data?.x) || rt.unit.x) - rt.unit.x;
      const dz = (Number(data?.z) || rt.unit.z) - rt.unit.z;
      const dist = Math.hypot(dx, dz);
      const clampDist = Math.min(dist, 9.5);
      const wx = dist > 0.1 ? rt.unit.x + (dx / dist) * clampDist : rt.unit.x;
      const wz = dist > 0.1 ? rt.unit.z + (dz / dist) * clampDist : rt.unit.z;

      // Cap 3 active wards per player (remove oldest)
      const ownedWards = [...this.state.wards.values()].filter((w) => w.ownerId === p.id);
      if (ownedWards.length >= 3) {
        this.state.wards.delete(ownedWards[0].id);
      }

      const ward = new WardSchema();
      ward.id = nextId('ward');
      ward.team = rt.unit.team;
      ward.ownerId = p.id;
      ward.x = wx;
      ward.z = wz;
      ward.remainingSec = 90;
      this.state.wards.set(ward.id, ward);
      p.wardCd = 45;
      this.updateVisionViews();
    });

    this.onMessage('buy_item', (client, data: { itemId: string }) => {
      const p = this.state.players.get(client.sessionId);
      const rt = this.playerRun.get(client.sessionId);
      if (!p || !rt || typeof data?.itemId !== 'string') return;

      // Enforce Fountain proximity (LoL 1:1 rule)
      const fountain = MAP_DATA.fountains[rt.unit.team];
      if (Math.hypot(rt.unit.x - fountain.x, rt.unit.z - fountain.z) > fountain.radius + 4) {
        client.send('shop_notice', { ok: false, message: 'Hãy đứng ở Bệ đá cổ (Fountain) để mua trang bị!' });
        return;
      }

      const res = tryPurchaseItem(p.gold, rt.equippedItemIds, data.itemId, this.config.items);
      if (!res.ok) {
        client.send('shop_notice', { ok: false, message: res.error ?? 'Cannot buy item' });
        return;
      }

      p.gold = res.gold;
      rt.equippedItemIds = res.ownedItemIds;
      p.itemsJson = JSON.stringify(rt.equippedItemIds);
      this.recomputePlayerStats(p, rt);
      client.send('shop_notice', { ok: true, message: `Đã mua trang bị (-${res.costPaid}g)` });
    });

    this.onMessage('sell_item', (client, data: { slotIndex: number }) => {
      const p = this.state.players.get(client.sessionId);
      const rt = this.playerRun.get(client.sessionId);
      if (!p || !rt || typeof data?.slotIndex !== 'number') return;
      const fountain = MAP_DATA.fountains[rt.unit.team];
      if (Math.hypot(rt.unit.x - fountain.x, rt.unit.z - fountain.z) > fountain.radius + 4) {
        client.send('shop_notice', { ok: false, message: 'Hãy đứng ở Bệ đá cổ (Fountain) để bán trang bị!' });
        return;
      }
      const res = sellItemAtSlot(p.gold, rt.equippedItemIds, data.slotIndex, this.config.items);
      if (!res.ok) return;
      p.gold = res.gold;
      rt.equippedItemIds = res.ownedItemIds;
      p.itemsJson = JSON.stringify(rt.equippedItemIds);
      this.recomputePlayerStats(p, rt);
      client.send('shop_notice', { ok: true, message: `Đã bán trang bị (+${res.refund}g)` });
    });

    this.onMessage('use_item', (client, data: { slotIndex: number }) => {
      const p = this.state.players.get(client.sessionId);
      const rt = this.playerRun.get(client.sessionId);
      if (!p || !rt || !rt.unit.alive) return;
      const idx = Number(data?.slotIndex);
      const itemId = rt.equippedItemIds[idx];
      if (!itemId || (rt.itemCooldowns[idx] ?? 0) > 0) return;
      const item = this.config.items.find((i) => i.id === itemId);
      if (!item || item.activeEffects.length === 0) return;

      rt.itemCooldowns[idx] = Math.max(5, item.activeCooldown);
      for (const ev of applyEffectPipeline(rt.unit, rt.unit, item.activeEffects, 1)) {
        this.handleCombatEvent(ev);
      }
      if (item.tier === 'CONSUMABLE') {
        rt.equippedItemIds.splice(idx, 1);
        p.itemsJson = JSON.stringify(rt.equippedItemIds);
      }
    });

    this.onMessage('switch_champion', (client, data: { slug: string }) => {
      const p = this.state.players.get(client.sessionId);
      const rt = this.playerRun.get(client.sessionId);
      const champ = this.config.champions.find((c) => c.slug === data?.slug);
      if (!p || !rt || !champ) return;
      p.championSlug = champ.slug;
      this.recomputePlayerStats(p, rt, true);
    });

    this.onMessage('level_up', (client, data: { slot: 'Q' | 'W' | 'E' | 'R' }) => {
      const p = this.state.players.get(client.sessionId);
      if (!p || p.skillPoints <= 0) return;
      if (data?.slot === 'R') {
        const allowedRanks = p.level >= 16 ? 3 : p.level >= 11 ? 2 : p.level >= 6 ? 1 : 0;
        if (p.rankR < allowedRanks) {
          p.rankR += 1;
          p.skillPoints -= 1;
        }
        return;
      }
      const key = `rank${data?.slot}` as 'rankQ' | 'rankW' | 'rankE';
      if (p[key] < GAME_CONSTANTS.BASIC_SKILL_MAX_RANK) {
        p[key] += 1;
        p.skillPoints -= 1;
      }
    });

    this.onMessage('chat_message', (client, data: { channel?: 'TEAM' | 'ALL'; text: string }) => {
      const sender = this.state.players.get(client.sessionId);
      const text = String(data?.text ?? '').trim().slice(0, 200);
      if (!sender || !text) return;
      const channel = data?.channel === 'ALL' ? 'ALL' : 'TEAM';
      const payload = { from: sender.name, team: sender.team, channel, text, at: Date.now() };
      if (channel === 'ALL') {
        this.broadcast('chat_message', payload);
      } else {
        for (const c of this.clients) {
          const p = this.state.players.get(c.sessionId);
          if (p && p.team === sender.team) c.send('chat_message', payload);
        }
      }
    });

    this.onMessage('cast_summoner', (client, data: { index: 0 | 1; targetX: number; targetZ: number }) => {
      if (this.state.winnerTeam) return;
      const p = this.state.players.get(client.sessionId);
      const rt = this.playerRun.get(client.sessionId);
      if (!p || !rt || !rt.unit.alive || rt.unit.stunTimer > 0) return;

      const spell = (data.index === 0 ? p.spell1 : p.spell2) as SummonerSpellId;
      const cdKey = data.index === 0 ? 'cdD' : 'cdF';
      if (p[cdKey] > 0) return;

      if (spell === 'FLASH') {
        p[cdKey] = 22;
        const dx = (data.targetX ?? p.x) - rt.unit.x;
        const dz = (data.targetZ ?? p.z) - rt.unit.z;
        const dist = Math.hypot(dx, dz) || 1;
        const dest = findSafeBlinkPoint(rt.unit.x + (dx / dist) * 6.5, rt.unit.z + (dz / dist) * 6.5, rt.unit.radius);
        rt.unit.x = dest.x;
        rt.unit.z = dest.z;
        rt.moveTarget = null;
        rt.pathQueue = [];
        this.broadcast('combat_event', { kind: 'DASH', sourceId: p.id, targetId: p.id, x: dest.x, z: dest.z });
      } else if (spell === 'HEAL') {
        p[cdKey] = 24;
        const healAmt = 140 + p.level * 18;
        rt.unit.hp = Math.min(rt.unit.maxHp, rt.unit.hp + healAmt);
        rt.unit.buffs.push({ stats: { moveSpeedPercent: 0.3 }, remainingSec: 2.5 });
        this.recomputePlayerStats(p, rt);
        this.broadcast('combat_event', { kind: 'HEAL', sourceId: p.id, targetId: p.id, amount: healAmt, x: rt.unit.x, z: rt.unit.z });
      } else if (spell === 'GHOST') {
        p[cdKey] = 20;
        rt.unit.buffs.push({ stats: { moveSpeedPercent: 0.42 }, remainingSec: 8 });
        this.recomputePlayerStats(p, rt);
      } else if (spell === 'IGNITE') {
        const tgt = [...this.playerRun.values()].find(
          (o) => o.unit.alive && o.unit.team !== rt.unit.team && Math.hypot(o.unit.x - rt.unit.x, o.unit.z - rt.unit.z) <= 10,
        );
        if (!tgt) return;
        p[cdKey] = 20;
        this.applyDirectDamage(p.id, tgt.unit, 80 + p.level * 22, 'TRUE');
      } else if (spell === 'SMITE') {
        const mon = [...this.monsterRun.values()].find(
          (m) => m.unit.alive && Math.hypot(m.unit.x - rt.unit.x, m.unit.z - rt.unit.z) <= 10.5,
        );
        if (!mon) return;
        p[cdKey] = 15;
        this.applyDirectDamage(p.id, mon.unit, 600 + p.level * 40, 'TRUE');
      } else if (spell === 'EXHAUST') {
        const tgt = [...this.playerRun.values()].find(
          (o) => o.unit.alive && o.unit.team !== rt.unit.team && Math.hypot(o.unit.x - rt.unit.x, o.unit.z - rt.unit.z) <= 10,
        );
        if (!tgt) return;
        p[cdKey] = 22;
        tgt.unit.slowTimer = Math.max(tgt.unit.slowTimer, 3.0);
        tgt.unit.slowMagnitude = Math.max(tgt.unit.slowMagnitude, 0.4);
        this.broadcast('combat_event', { kind: 'CC', sourceId: p.id, targetId: tgt.unit.id, ccType: 'SLOW', x: tgt.unit.x, z: tgt.unit.z });
      }
    });

    this.onMessage('cast_skill', (client, data: { slot: 'Q' | 'W' | 'E' | 'R'; targetX: number; targetZ: number; targetId?: string }) => {
      this.performSkillCast(client.sessionId, data?.slot, data?.targetX, data?.targetZ, data?.targetId);
    });
  }

  private performSkillCast(
    casterId: string,
    slot: 'Q' | 'W' | 'E' | 'R',
    targetX?: number,
    targetZ?: number,
    targetId?: string,
  ) {
    if (this.state.winnerTeam) return;
    const p = this.state.players.get(casterId);
    const rt = this.playerRun.get(casterId);
    if (!p || !rt || !rt.unit.alive || rt.unit.stunTimer > 0 || rt.unit.silenceTimer > 0) return;
    const champ = this.config.champions.find((c) => c.slug === p.championSlug);
    const skill = champ?.skills.find((s) => s.slot === slot);
    if (!champ || !skill) return;

    const cdKey = `cd${slot}` as 'cdQ' | 'cdW' | 'cdE' | 'cdR';
    const rankKey = `rank${slot}` as 'rankQ' | 'rankW' | 'rankE' | 'rankR';
    const rank = p[rankKey];
    if (rank <= 0 || p[cdKey] > 0) return;

    const cost = skill.costs[Math.min(skill.costs.length - 1, rank - 1)] ?? 0;
    if (p.mana < cost) return;

    const derived = this.getPlayerDerivedStats(p, rt);
    p.mana -= cost;
    const baseCd = skill.cooldowns[Math.min(skill.cooldowns.length - 1, rank - 1)] ?? 8;
    p[cdKey] = computeCooldown(baseCd, derived.abilityHaste);
    rt.isRecalling = false;
    rt.recallElapsed = 0;
    rt.revealedTimer = Math.max(rt.revealedTimer, 2.0);

    const allUnits = this.collectDamageableUnitsForTeam(rt.unit.team);
    const targetUnit = targetId ? allUnits.find((u) => u.id === targetId) : null;
    const tx = typeof targetX === 'number' ? targetX : rt.unit.x + Math.sin(p.facing) * skill.range;
    const tz = typeof targetZ === 'number' ? targetZ : rt.unit.z + Math.cos(p.facing) * skill.range;
    p.facing = Math.atan2(tx - rt.unit.x, tz - rt.unit.z);

    const res = executeSkillCast({
      caster: rt.unit,
      skill,
      rank,
      targetX: tx,
      targetZ: tz,
      targetUnit,
      allUnits,
    });

    for (const ev of res.events) this.handleCombatEvent(ev);

    for (const proj of res.projectiles) {
      const id = nextId('proj');
      this.projectiles.push({
        id,
        casterId: proj.casterId,
        team: proj.team,
        kind: 'SKILL',
        x: proj.x,
        z: proj.z,
        dirX: proj.dirX,
        dirZ: proj.dirZ,
        speed: proj.speed,
        remainingRange: proj.range,
        radius: proj.radius,
        color: proj.color,
        effects: proj.effects,
        rank: proj.rank,
      });
      const ps = new ProjectileSchema();
      ps.id = id;
      ps.team = proj.team;
      ps.kind = 'SKILL';
      ps.x = proj.x;
      ps.z = proj.z;
      ps.color = proj.color;
      ps.radius = proj.radius;
      this.state.projectiles.set(id, ps);
    }

    for (const z of res.zones) {
      const id = nextId('zone');
      this.zones.push({
        id,
        casterId: z.casterId,
        team: z.team,
        x: z.x,
        z: z.z,
        radius: z.radius,
        remainingSec: z.durationSec,
        nextPulseSec: 0.05,
        pulseIntervalSec: z.pulseIntervalSec,
        effects: z.effects,
        rank: z.rank,
      });
      const zs = new ZoneSchema();
      zs.id = id;
      zs.team = z.team;
      zs.x = z.x;
      zs.z = z.z;
      zs.radius = z.radius;
      zs.color = z.color;
      this.state.zones.set(id, zs);
    }
  }

  private getPlayerDerivedStats(p: PlayerSchema, rt: PlayerRuntime) {
    const champ = this.config.champions.find((c) => c.slug === p.championSlug) ?? this.config.champions[0];
    const items = rt.equippedItemIds
      .map((id) => this.config.items.find((it) => it.id === id))
      .filter((it): it is ItemConfig & { id: string } => Boolean(it));

    // Include temporary jungle objective buffs (Blue/Red/Baron/Dragon)
    const extraBuffs = [...rt.unit.buffs];
    if (rt.blueBuffTimer > 0) extraBuffs.push({ stats: { abilityHaste: 20 }, remainingSec: rt.blueBuffTimer });
    if (rt.redBuffTimer > 0) extraBuffs.push({ stats: { ad: 25 }, remainingSec: rt.redBuffTimer });
    if (rt.baronBuffTimer > 0) {
      extraBuffs.push({ stats: { ad: 40, ap: 50, moveSpeedPercent: 0.1 }, remainingSec: rt.baronBuffTimer });
    }
    const dragons = rt.unit.team === 'BLUE' ? this.state.blueDragons : this.state.redDragons;
    if (dragons > 0) {
      extraBuffs.push({
        stats: { ad: dragons * 8, ap: dragons * 12, armor: dragons * 6, mr: dragons * 6 },
        remainingSec: 999,
      });
    }
    return computeUnitStats(champ, p.level, items, extraBuffs);
  }

  private recomputePlayerStats(p: PlayerSchema, rt: PlayerRuntime, resetHpMana = false) {
    const stats = this.getPlayerDerivedStats(p, rt);
    const oldMax = rt.unit.maxHp || stats.maxHp;
    rt.unit.maxHp = stats.maxHp;
    if (resetHpMana) {
      rt.unit.hp = stats.maxHp;
      p.mana = stats.maxResource;
    } else if (stats.maxHp > oldMax) {
      rt.unit.hp += stats.maxHp - oldMax;
    }
    rt.unit.hp = Math.min(rt.unit.maxHp, rt.unit.hp);
    rt.unit.ad = stats.ad;
    rt.unit.ap = stats.ap;
    rt.unit.armor = stats.armor;
    rt.unit.mr = stats.mr;
    rt.unit.armorPenFlat = stats.armorPenFlat;
    rt.unit.armorPenPercent = stats.armorPenPercent;
    rt.unit.magicPenFlat = stats.magicPenFlat;
    rt.unit.magicPenPercent = stats.magicPenPercent;
    rt.unit.lifesteal = stats.lifesteal;
    rt.unit.omnivamp = stats.omnivamp;
    rt.unit.tenacity = stats.tenacity;

    p.maxHp = stats.maxHp;
    p.maxMana = stats.maxResource;
    p.ad = stats.ad;
    p.ap = stats.ap;
    p.armor = stats.armor;
    p.mr = stats.mr;
    p.attackSpeed = Number(stats.attackSpeed.toFixed(2));
    p.critChance = stats.critChance;
    p.abilityHaste = stats.abilityHaste;
    p.moveSpeed = stats.moveSpeed;
    const champ = this.config.champions.find((c) => c.slug === p.championSlug);
    if (champ) p.resourceType = champ.resourceType;
  }

  private grantXpToNearbyAllies(team: TeamId, x: number, z: number, totalXp: number) {
    const nearby: Array<{ p: PlayerSchema; rt: PlayerRuntime }> = [];
    for (const [id, p] of this.state.players.entries()) {
      const rt = this.playerRun.get(id);
      if (!rt || !rt.unit.alive || rt.unit.team !== team) continue;
      if (Math.hypot(rt.unit.x - x, rt.unit.z - z) <= GAME_CONSTANTS.XP_SHARE_RADIUS) {
        nearby.push({ p, rt });
      }
    }
    if (nearby.length === 0) return;
    const share = Math.round(totalXp / nearby.length);
    for (const { p, rt } of nearby) {
      if (p.level >= GAME_CONSTANTS.MAX_LEVEL) continue;
      p.xp += share;
      while (p.xp >= p.xpToNext && p.level < GAME_CONSTANTS.MAX_LEVEL) {
        p.xp -= p.xpToNext;
        p.level += 1;
        p.xpToNext = xpRequiredForLevel(p.level);
        p.skillPoints += 1;
        this.recomputePlayerStats(p, rt);
        this.broadcast('combat_event', { kind: 'LEVEL_UP', sourceId: p.id, targetId: p.id, amount: p.level, x: rt.unit.x, z: rt.unit.z });
      }
    }
  }

  private handleCombatEvent(ev: { kind: string; sourceId: string; targetId: string; amount?: number; damageType?: string; x: number; z: number; ccType?: string }) {
    this.broadcast('combat_event', ev);

    // Track damage dealt & Champion-vs-Champion aggro for LoL Turret Aggro Switch!
    if (ev.kind === 'DAMAGE') {
      const srcSchema = this.state.players.get(ev.sourceId);
      if (srcSchema && ev.amount) srcSchema.damageDealt += Math.round(ev.amount);
      const srcPlayer = this.playerRun.get(ev.sourceId);
      const tgtPlayer = this.playerRun.get(ev.targetId);
      if (srcPlayer && tgtPlayer && srcPlayer.unit.team !== tgtPlayer.unit.team) {
        srcPlayer.lastDamagedEnemyChampAt = this.elapsed;
        tgtPlayer.recentDamagers.set(ev.sourceId, this.elapsed);
      }
      // Aggro jungle monster when damaged
      const monster = this.monsterRun.get(ev.targetId);
      if (monster && monster.unit.alive && srcPlayer) {
        monster.aggroTargetId = ev.sourceId;
      }
    }

    if (ev.kind !== 'KILL') return;

    const killerPlayer = this.state.players.get(ev.sourceId);
    const killerRt = this.playerRun.get(ev.sourceId);

    // 1. Champion killed (Full 1:1 LoL First Blood, Multi-kills, Streaks, Shut Down, Assists & ACE!)
    const victimPlayer = this.state.players.get(ev.targetId);
    const victimRt = this.playerRun.get(ev.targetId);
    if (victimPlayer && victimRt) {
      victimPlayer.deaths += 1;
      victimPlayer.alive = false;
      victimPlayer.respawnTimer = 6 + victimPlayer.level * 1.5;

      const victimSpreeBefore = victimRt.killingSpree;
      victimRt.killingSpree = 0;
      victimRt.multiKillCount = 0;

      // Credit real assists to allied champions who damaged victim within last 10s
      const assistSlugs: string[] = [];
      for (const [assisterId, at] of victimRt.recentDamagers.entries()) {
        if (assisterId === ev.sourceId || this.elapsed - at > 10) continue;
        const ap = this.state.players.get(assisterId);
        if (ap && ap.team !== victimPlayer.team) {
          ap.assists += 1;
          ap.gold += 150;
          assistSlugs.push(ap.championSlug);
        }
      }
      victimRt.recentDamagers.clear();

      const killerChampName = killerPlayer
        ? (this.config.champions.find((c) => c.slug === killerPlayer.championSlug)?.name ?? killerPlayer.name)
        : 'Trụ / Quái';
      const victimChampName =
        this.config.champions.find((c) => c.slug === victimPlayer.championSlug)?.name ?? victimPlayer.name;

      if (killerPlayer && killerRt) {
        killerPlayer.kills += 1;
        if (killerRt.unit.team === 'BLUE') this.state.blueKills += 1;
        else this.state.redKills += 1;

        const isFirstBlood = !this.firstBloodTaken;
        this.firstBloodTaken = true;
        const shutDownGold = victimSpreeBefore >= 3 ? Math.min(700, 150 + (victimSpreeBefore - 3) * 150) : 0;
        const baseGold = isFirstBlood ? 400 : 300;
        killerPlayer.gold += baseGold + shutDownGold;
        this.grantXpToNearbyAllies(killerRt.unit.team, ev.x, ev.z, 260);

        killerRt.killingSpree += 1;
        if (this.elapsed - killerRt.lastKillAt <= 10) {
          killerRt.multiKillCount += 1;
        } else {
          killerRt.multiKillCount = 1;
        }
        killerRt.lastKillAt = this.elapsed;

        const multiNames: Record<number, string> = {
          2: 'DOUBLE KILL!',
          3: 'TRIPLE KILL!',
          4: 'QUADRA KILL!',
          5: 'PENTA KILL!',
        };
        const spreeNames: Record<number, string> = {
          3: 'ĐANG HĂNG MÁU!',
          4: 'KHÔNG THỂ NGĂN CẢN!',
          5: 'BẤT KHẢ CHIẾN BẠI!',
          6: 'THẦN THÁNH!',
        };

        let category: AnnouncerEventPayload['category'] = 'KILL';
        let headline = `${killerChampName} đã hạ gục ${victimChampName}!`;
        let subtitle: string | undefined;

        if (killerRt.multiKillCount >= 2) {
          category = 'MULTI';
          headline = multiNames[Math.min(5, killerRt.multiKillCount)] ?? 'PENTA KILL!';
          subtitle = `${killerChampName} hạ gục ${victimChampName}`;
        } else if (isFirstBlood) {
          category = 'KILL';
          headline = 'CHIẾN CÔNG ĐẦU!';
          subtitle = `${killerChampName} đã hạ gục ${victimChampName} (+400 Vàng)`;
        } else if (shutDownGold > 0) {
          category = 'SHUTDOWN';
          headline = `CHẤM DỨT! (+${shutDownGold} Vàng)`;
          subtitle = `${killerChampName} chấm dứt chuỗi của ${victimChampName}`;
        } else if (killerRt.killingSpree >= 3) {
          category = 'STREAK';
          headline = `${killerChampName} ${spreeNames[killerRt.killingSpree] ?? 'HUYỀN THOẠI!'}`;
          subtitle = `Chuỗi ${killerRt.killingSpree} hạ gục liên tiếp`;
        }

        this.emitAnnouncer({
          category,
          headline,
          subtitle,
          killerSlug: killerPlayer.championSlug,
          killerName: killerChampName,
          killerTeam: killerRt.unit.team,
          victimSlug: victimPlayer.championSlug,
          victimName: victimChampName,
          victimTeam: victimRt.unit.team,
          assistSlugs,
          bountyGold: shutDownGold > 0 ? shutDownGold : undefined,
          iconKind: 'SWORD',
          showInKillFeed: true,
        });

        // Check ACE (all opposing champions dead simultaneously)
        const enemyTeamAlive = [...this.playerRun.values()].some(
          (o) => o.unit.team === victimRt.unit.team && o.unit.alive,
        );
        const enemyTeamCount = [...this.playerRun.values()].filter((o) => o.unit.team === victimRt.unit.team).length;
        if (!enemyTeamAlive && enemyTeamCount >= 2) {
          this.emitAnnouncer({
            category: 'ACE',
            headline: 'QUÉT SẠCH! (ACE)',
            subtitle: `Đội ${killerRt.unit.team === 'BLUE' ? 'Xanh' : 'Đỏ'} đã quét sạch toàn bộ đối phương!`,
            killerTeam: killerRt.unit.team,
            iconKind: 'SWORD',
            showInKillFeed: false,
          });
        }
      } else {
        this.emitAnnouncer({
          category: 'KILL',
          headline: `${victimChampName} đã bị hạ gục!`,
          victimSlug: victimPlayer.championSlug,
          victimName: victimChampName,
          victimTeam: victimRt.unit.team,
          iconKind: 'TURRET',
          showInKillFeed: true,
        });
      }
      return;
    }

    // 2. Minion killed (Last-hit gold + shared XP!)
    const victimMinion = this.minionRun.get(ev.targetId);
    if (victimMinion) {
      const killerTeam: TeamId = victimMinion.unit.team === 'BLUE' ? 'RED' : 'BLUE';
      if (killerPlayer) {
        killerPlayer.cs += 1;
        killerPlayer.gold += victimMinion.goldBounty;
      }
      this.grantXpToNearbyAllies(killerTeam, ev.x, ev.z, victimMinion.xpBounty);
      this.state.minions.delete(ev.targetId);
      this.minionRun.delete(ev.targetId);
      return;
    }

    // 3. Jungle Monster killed (Buffs, Dragon stacks, Baron Buff!)
    const victimMonster = this.monsterRun.get(ev.targetId);
    if (victimMonster) {
      const ms = this.state.monsters.get(ev.targetId);
      const specStats = MONSTER_SPECS[victimMonster.spec.kind];
      victimMonster.respawnSec = specStats.respawn;
      victimMonster.aggroTargetId = null;
      if (ms) {
        ms.alive = false;
        ms.hp = 0;
        ms.respawnTimer = specStats.respawn;
      }
      if (killerPlayer && killerRt) {
        killerPlayer.cs += 4;
        killerPlayer.gold += victimMonster.goldBounty;
        this.grantXpToNearbyAllies(killerRt.unit.team, ev.x, ev.z, victimMonster.xpBounty);

        if (victimMonster.spec.kind === 'BLUE_BUFF') {
          killerRt.blueBuffTimer = 90;
          this.recomputePlayerStats(killerPlayer, killerRt);
        } else if (victimMonster.spec.kind === 'RED_BUFF') {
          killerRt.redBuffTimer = 90;
          this.recomputePlayerStats(killerPlayer, killerRt);
        } else if (victimMonster.spec.kind === 'DRAGON') {
          if (killerRt.unit.team === 'BLUE') this.state.blueDragons += 1;
          else this.state.redDragons += 1;
          for (const [pid, pl] of this.state.players.entries()) {
            const prt = this.playerRun.get(pid);
            if (prt && prt.unit.team === killerRt.unit.team) this.recomputePlayerStats(pl, prt);
          }
          this.emitAnnouncer({
            category: 'OBJECTIVE',
            headline: `Đội ${killerRt.unit.team === 'BLUE' ? 'Xanh' : 'Đỏ'} đã hạ gục Rồng Nguyên Tố!`,
            killerSlug: killerPlayer.championSlug,
            killerName: killerPlayer.name,
            killerTeam: killerRt.unit.team,
            iconKind: 'DRAGON',
            showInKillFeed: true,
          });
        } else if (victimMonster.spec.kind === 'BARON') {
          for (const [pid, pl] of this.state.players.entries()) {
            const prt = this.playerRun.get(pid);
            if (prt && prt.unit.team === killerRt.unit.team && prt.unit.alive) {
              prt.baronBuffTimer = 120;
              this.recomputePlayerStats(pl, prt);
            }
          }
          this.emitAnnouncer({
            category: 'OBJECTIVE',
            headline: `Đội ${killerRt.unit.team === 'BLUE' ? 'Xanh' : 'Đỏ'} đã hạ gục Baron!`,
            subtitle: 'Toàn đội nhận Bùa Lợi Baron trong 120 giây',
            killerSlug: killerPlayer.championSlug,
            killerName: killerPlayer.name,
            killerTeam: killerRt.unit.team,
            iconKind: 'BARON',
            showInKillFeed: true,
          });
        }
      }
      return;
    }

    // 4. Turret destroyed
    const victimTurret = this.state.turrets.get(ev.targetId);
    if (victimTurret) {
      victimTurret.alive = false;
      victimTurret.hp = 0;
      victimTurret.targetId = '';
      if (killerPlayer) killerPlayer.gold += 250;
      this.emitAnnouncer({
        category: 'STRUCTURE',
        headline: `Trụ phe ${victimTurret.team === 'BLUE' ? 'Xanh' : 'Đỏ'} đã bị phá hủy!`,
        subtitle: `Đường ${victimTurret.lane === 'TOP' ? 'Trên' : victimTurret.lane === 'BOT' ? 'Dưới' : victimTurret.lane === 'MID' ? 'Giữa' : 'Nhà Chính'}`,
        killerSlug: killerPlayer?.championSlug,
        killerTeam: victimTurret.team === 'BLUE' ? 'RED' : 'BLUE',
        victimTeam: victimTurret.team as TeamId,
        iconKind: 'TURRET',
        showInKillFeed: true,
      });
      return;
    }

    // 5. Inhibitor destroyed (5-minute respawn timer -> spawns Super Minions!)
    const victimInhib = this.inhibRun.get(ev.targetId);
    if (victimInhib) {
      victimInhib.respawnTimer = GAME_CONSTANTS.INHIBITOR_RESPAWN_SEC;
      const is = this.state.inhibitors.get(ev.targetId);
      if (is) {
        is.alive = false;
        is.hp = 0;
        is.respawnTimer = GAME_CONSTANTS.INHIBITOR_RESPAWN_SEC;
      }
      this.emitAnnouncer({
        category: 'STRUCTURE',
        headline: `Nhà Lính phe ${victimInhib.unit.team === 'BLUE' ? 'Xanh' : 'Đỏ'} đã bị phá hủy!`,
        subtitle: 'Lính Siêu Cấp sẽ bắt đầu xuất kích',
        killerSlug: killerPlayer?.championSlug,
        killerTeam: victimInhib.unit.team === 'BLUE' ? 'RED' : 'BLUE',
        victimTeam: victimInhib.unit.team,
        iconKind: 'INHIB',
        showInKillFeed: true,
      });
      return;
    }

    // 6. Nexus destroyed -> Victory / Defeat + persist Match history to DB!
    const victimNexus = this.state.nexuses.get(ev.targetId);
    if (victimNexus) {
      victimNexus.alive = false;
      victimNexus.hp = 0;
      this.state.winnerTeam = victimNexus.team === 'BLUE' ? 'RED' : 'BLUE';
      this.emitAnnouncer({
        category: 'GAME',
        headline: `ĐỘI ${this.state.winnerTeam === 'BLUE' ? 'XANH' : 'ĐỎ'} CHIẾN THẮNG!`,
        killerTeam: this.state.winnerTeam as TeamId,
        iconKind: 'TURRET',
        showInKillFeed: false,
      });
      void this.persistCompletedMatch(this.state.winnerTeam);
    }
  }

  private async persistCompletedMatch(winnerTeam: string) {
    try {
      const champMap = new Map(this.config.champions.map((c) => [c.slug, c.id]));
      const participants = [...this.state.players.values()]
        .map((p) => {
          const rt = this.playerRun.get(p.id);
          const championId = champMap.get(p.championSlug);
          if (!championId) return null;
          return {
            userId: rt?.userId && !rt.userId.startsWith('guest_') ? rt.userId : null,
            isBot: p.isBot,
            botDifficulty: p.isBot ? p.botDifficulty || 'MEDIUM' : null,
            assignedLane: p.assignedLane || 'MID',
            team: p.team,
            championId,
            summonerSpell1: p.spell1,
            summonerSpell2: p.spell2,
            kills: p.kills,
            deaths: p.deaths,
            assists: p.assists,
            cs: p.cs,
            goldEarned: Math.floor(p.gold),
            damageDealt: Math.floor(p.damageDealt),
            level: p.level,
            itemsJson: p.itemsJson,
          };
        })
        .filter((x): x is NonNullable<typeof x> => x !== null);

      await prisma.match.create({
        data: {
          mode: this.matchMode,
          status: 'COMPLETED',
          winnerTeam,
          configVersion: this.config.version,
          durationSec: Math.floor(this.elapsed),
          startedAt: this.matchStartedAt,
          endedAt: new Date(),
          participants: { create: participants },
        },
      });
    } catch (err) {
      console.error('[match] Failed to persist match history:', err);
    }
  }

  private spawnMinionWave() {
    this.waveCount += 1;
    const isCannonWave = this.waveCount % 3 === 0;
    const lanes = ['TOP', 'MID', 'BOT'] as const;

    for (const team of ['BLUE', 'RED'] as const) {
      const enemyTeam: TeamId = team === 'BLUE' ? 'RED' : 'BLUE';
      for (const lane of lanes) {
        const wps = getLaneWaypoints(lane, team);
        const start = wps[0];
        const enemyInhib = this.state.inhibitors.get(`${enemyTeam}_INHIB_${lane}`);
        const spawnSuper = enemyInhib ? !enemyInhib.alive : false;

        const roster: Array<'MELEE' | 'CASTER' | 'CANNON' | 'SUPER'> = [
          'MELEE',
          'MELEE',
          'MELEE',
          'CASTER',
          'CASTER',
          'CASTER',
        ];
        if (spawnSuper) roster.push('SUPER');
        else if (isCannonWave) roster.push('CANNON');

        roster.forEach((kind, idx) => {
          const spec = MINION_SPECS[kind];
          const id = nextId(`min_${team[0]}_${lane[0]}`);
          const offsetAngle = (idx / roster.length) * Math.PI * 2;
          const sx = start.x + Math.cos(offsetAngle) * 1.8;
          const sz = start.z + Math.sin(offsetAngle) * 1.8;

          const ms = new MinionSchema();
          ms.id = id;
          ms.team = team;
          ms.kind = kind;
          ms.lane = lane;
          ms.x = sx;
          ms.z = sz;
          ms.hp = spec.hp;
          ms.maxHp = spec.hp;
          ms.alive = true;
          this.state.minions.set(id, ms);

          this.minionRun.set(id, {
            unit: makeBaseUnit(id, team, sx, sz, spec.radius, spec.hp, spec.ad, spec.armor, spec.armor),
            kind,
            lane,
            waypoints: wps,
            wpIndex: 1,
            attackRange: spec.range,
            attackCooldown: 0,
            moveSpeed: spec.speed,
            goldBounty: spec.gold,
            xpBounty: spec.xp,
          });
        });
      }
    }
  }

  private stepTick(dt: number) {
    if (this.state.winnerTeam) return;
    this.elapsed += dt;
    this.state.matchTimeSec = Math.floor(this.elapsed);

    // Timed LoL Opening Announcer Cues
    if (!this.announcedWelcome && this.elapsed >= 1.2) {
      this.announcedWelcome = true;
      this.emitAnnouncer({ category: 'GAME', headline: 'Chào mừng đến với Đấu Trường!', iconKind: 'MINION' });
    }
    if (!this.announcedMinionWarn && this.elapsed >= 4.2) {
      this.announcedMinionWarn = true;
      this.emitAnnouncer({ category: 'GAME', headline: 'Còn 30 giây nữa lính sẽ xuất hiện', subtitle: 'Chuẩn bị ra đường!', iconKind: 'MINION' });
    }

    // Spawn Minion Waves every 30s (cap active minions for steady 30Hz server tick)
    if (this.elapsed >= this.nextWaveAt) {
      this.nextWaveAt += GAME_CONSTANTS.MINION_WAVE_INTERVAL_SEC;
      if (!this.announcedMinionSpawn) {
        this.announcedMinionSpawn = true;
        this.emitAnnouncer({ category: 'GAME', headline: 'Lính đã xuất hiện!', iconKind: 'MINION' });
      }
      if (this.minionRun.size < 140) {
        this.spawnMinionWave();
      }
    }

    this.stepBots(dt);
    this.stepPlayers(dt);
    this.stepMinions(dt);
    this.stepMonsters(dt);
    this.stepTurrets(dt);
    this.stepInhibitorsAndWards(dt);
    this.stepProjectiles(dt);
    this.stepZones(dt);

    // Update Server-Side Fog of War StateViews at 10Hz
    this.visionAccum += dt;
    if (this.visionAccum >= 0.1) {
      this.visionAccum = 0;
      this.updateVisionViews();
    }

    // Sync non-positional 10-player scoreboard at 2Hz (never leaks Fog of War coordinates)
    this.scoreboardAccum += dt;
    if (this.scoreboardAccum >= 0.5) {
      this.scoreboardAccum = 0;
      for (const [pid, pl] of this.state.players.entries()) {
        this.syncScoreboardEntry(pid, pl);
      }
    }
  }

  private syncScoreboardEntry(id: string, p: PlayerSchema) {
    let sb = this.state.scoreboard.get(id);
    if (!sb) {
      sb = new ScoreboardEntrySchema();
      sb.id = id;
      this.state.scoreboard.set(id, sb);
    }
    sb.name = p.name;
    sb.team = p.team;
    sb.championSlug = p.championSlug;
    sb.isBot = p.isBot;
    sb.level = p.level;
    sb.kills = p.kills;
    sb.deaths = p.deaths;
    sb.assists = p.assists;
    sb.cs = p.cs;
    sb.gold = Math.floor(p.gold);
    sb.alive = p.alive;
    sb.respawnTimer = Math.ceil(p.respawnTimer);
    sb.spell1 = p.spell1;
    sb.spell2 = p.spell2;
    sb.itemsJson = p.itemsJson;
    sb.damageDealt = Math.floor(p.damageDealt);
  }

  private stepBots(dt: number) {
    for (const [id, p] of this.state.players.entries()) {
      const rt = this.playerRun.get(id);
      if (!rt || !rt.isBot || !rt.unit.alive) continue;

      // Auto-spend skill points (R > Q > E > W)
      while (p.skillPoints > 0) {
        const rMax = p.level >= 16 ? 3 : p.level >= 11 ? 2 : p.level >= 6 ? 1 : 0;
        if (p.rankR < rMax) p.rankR += 1;
        else if (p.rankQ < 5) p.rankQ += 1;
        else if (p.rankE < 5) p.rankE += 1;
        else if (p.rankW < 5) p.rankW += 1;
        else break;
        p.skillPoints -= 1;
      }

      rt.botThinkTimer -= dt;
      if (rt.botThinkTimer > 0) continue;
      rt.botThinkTimer = rt.botDifficulty === 'HARD' ? 0.25 : rt.botDifficulty === 'MEDIUM' ? 0.4 : 0.6;

      if (rt.isRecalling) continue;

      const champ = this.config.champions.find((c) => c.slug === p.championSlug) ?? this.config.champions[0];
      const readySkills: Array<{ slot: 'Q' | 'W' | 'E' | 'R'; range: number }> = [];
      for (const slot of ['R', 'Q', 'E', 'W'] as const) {
        const sk = champ.skills.find((s) => s.slot === slot);
        const rank = p[`rank${slot}` as 'rankQ' | 'rankW' | 'rankE' | 'rankR'];
        const cd = p[`cd${slot}` as 'cdQ' | 'cdW' | 'cdE' | 'cdR'];
        const cost = sk?.costs[Math.min((sk?.costs.length ?? 1) - 1, Math.max(0, rank - 1))] ?? 0;
        if (sk && rank > 0 && cd <= 0 && p.mana >= cost) {
          readySkills.push({ slot, range: sk.range || 6 });
        }
      }

      const enemyChamps = [...this.playerRun.values()]
        .filter((o) => o.unit.alive && o.unit.team !== rt.unit.team)
        .map((o) => ({ id: o.unit.id, team: o.unit.team, x: o.unit.x, z: o.unit.z, hp: o.unit.hp, maxHp: o.unit.maxHp, alive: true }));
      const alliedMinions = [...this.minionRun.values()]
        .filter((m) => m.unit.alive && m.unit.team === rt.unit.team)
        .map((m) => ({ id: m.unit.id, team: m.unit.team, x: m.unit.x, z: m.unit.z, hp: m.unit.hp, maxHp: m.unit.maxHp, alive: true }));
      const enemyMinions = [...this.minionRun.values()]
        .filter((m) => m.unit.alive && m.unit.team !== rt.unit.team)
        .map((m) => ({ id: m.unit.id, team: m.unit.team, x: m.unit.x, z: m.unit.z, hp: m.unit.hp, maxHp: m.unit.maxHp, alive: true }));
      const enemyTurrets = [...this.turretRun.values()]
        .filter((t) => t.unit.alive && t.unit.team !== rt.unit.team)
        .map((t) => ({ id: t.unit.id, team: t.unit.team, x: t.unit.x, z: t.unit.z, hp: t.unit.hp, maxHp: t.unit.maxHp, alive: true, attackRange: 10.5 }));
      const enemyStructures = [
        ...[...this.inhibRun.keys()].map((iid) => this.isUnitTargetableEnemy(rt.unit.team, iid)),
        ...[...this.nexusRun.keys()].map((nid) => this.isUnitTargetableEnemy(rt.unit.team, nid)),
      ]
        .filter((u): u is CombatUnit => Boolean(u))
        .map((u) => ({ id: u.id, team: u.team, x: u.x, z: u.z, hp: u.hp, maxHp: u.maxHp, alive: true }));
      const aliveMonsters = [...this.monsterRun.values()]
        .filter((m) => m.unit.alive)
        .map((m) => ({ id: m.unit.id, team: 'NEUTRAL' as const, x: m.unit.x, z: m.unit.z, hp: m.unit.hp, maxHp: m.unit.maxHp, alive: true }));

      const action = decideBotAction({
        botId: id,
        team: rt.unit.team,
        role: champ.role,
        difficulty: rt.botDifficulty,
        assignedLane: rt.assignedLane,
        x: rt.unit.x,
        z: rt.unit.z,
        hp: rt.unit.hp,
        maxHp: rt.unit.maxHp,
        ad: rt.unit.ad,
        gold: p.gold,
        attackRange: champ.attackRange,
        ownedItemIds: rt.equippedItemIds,
        readySkills,
        enemyChamps,
        alliedMinions,
        enemyMinions,
        enemyTurrets,
        enemyStructures,
        aliveMonsters,
        itemCatalog: this.config.items,
      });

      if (action.type === 'BUY_ITEM') {
        const res = tryPurchaseItem(p.gold, rt.equippedItemIds, action.itemId, this.config.items);
        if (res.ok) {
          p.gold = res.gold;
          rt.equippedItemIds = res.ownedItemIds;
          p.itemsJson = JSON.stringify(rt.equippedItemIds);
          this.recomputePlayerStats(p, rt);
        }
      } else if (action.type === 'RECALL') {
        rt.moveTarget = null;
        rt.attackTargetId = null;
        rt.isRecalling = true;
        rt.recallElapsed = 0;
      } else if (action.type === 'RETREAT' || action.type === 'MOVE') {
        rt.attackTargetId = null;
        this.setUnitDestination(rt, action.x, action.z);
      } else if (action.type === 'ATTACK') {
        rt.attackTargetId = action.targetId;
      } else if (action.type === 'CAST_SKILL') {
        this.performSkillCast(id, action.slot, action.targetX, action.targetZ, action.targetId);
      }
    }
  }

  private stepPlayers(dt: number) {
    for (const [id, p] of this.state.players.entries()) {
      const rt = this.playerRun.get(id);
      if (!rt) continue;

      if (!rt.unit.alive) {
        p.respawnTimer = Math.max(0, p.respawnTimer - dt);
        if (p.respawnTimer <= 0) {
          const spawn = getSpawnForTeam(rt.unit.team);
          rt.unit.alive = true;
          rt.unit.hp = rt.unit.maxHp;
          rt.unit.x = spawn.x;
          rt.unit.z = spawn.z;
          p.alive = true;
          p.mana = p.maxMana;
          rt.moveTarget = null;
          rt.attackTargetId = null;
        }
        continue;
      }

      p.cdQ = Math.max(0, p.cdQ - dt);
      p.cdW = Math.max(0, p.cdW - dt);
      p.cdE = Math.max(0, p.cdE - dt);
      p.cdR = Math.max(0, p.cdR - dt);
      p.cdD = Math.max(0, p.cdD - dt);
      p.cdF = Math.max(0, p.cdF - dt);
      p.wardCd = Math.max(0, p.wardCd - dt);
      for (const k of Object.keys(rt.itemCooldowns)) {
        const idx = Number(k);
        rt.itemCooldowns[idx] = Math.max(0, rt.itemCooldowns[idx] - dt);
      }

      rt.attackCooldown = Math.max(0, rt.attackCooldown - dt);
      rt.revealedTimer = Math.max(0, rt.revealedTimer - dt);
      rt.unit.stunTimer = Math.max(0, rt.unit.stunTimer - dt);
      rt.unit.rootTimer = Math.max(0, rt.unit.rootTimer - dt);
      rt.unit.silenceTimer = Math.max(0, rt.unit.silenceTimer - dt);
      rt.unit.slowTimer = Math.max(0, rt.unit.slowTimer - dt);
      if (rt.unit.slowTimer <= 0) rt.unit.slowMagnitude = 0;

      if (rt.unit.shieldTimer > 0) {
        rt.unit.shieldTimer = Math.max(0, rt.unit.shieldTimer - dt);
        if (rt.unit.shieldTimer <= 0) rt.unit.shield = 0;
      }

      let statsDirty = false;
      const prevBlue = rt.blueBuffTimer > 0;
      const prevRed = rt.redBuffTimer > 0;
      const prevBaron = rt.baronBuffTimer > 0;
      rt.blueBuffTimer = Math.max(0, rt.blueBuffTimer - dt);
      rt.redBuffTimer = Math.max(0, rt.redBuffTimer - dt);
      rt.baronBuffTimer = Math.max(0, rt.baronBuffTimer - dt);
      if ((prevBlue && rt.blueBuffTimer <= 0) || (prevRed && rt.redBuffTimer <= 0) || (prevBaron && rt.baronBuffTimer <= 0)) {
        statsDirty = true;
      }

      for (let i = rt.unit.buffs.length - 1; i >= 0; i--) {
        rt.unit.buffs[i].remainingSec -= dt;
        if (rt.unit.buffs[i].remainingSec <= 0) {
          rt.unit.buffs.splice(i, 1);
          statsDirty = true;
        }
      }
      if (statsDirty) this.recomputePlayerStats(p, rt);

      // Fountain, Blue/Red Buff & Passive regen
      const fountain = MAP_DATA.fountains[rt.unit.team];
      const inFountain = Math.hypot(rt.unit.x - fountain.x, rt.unit.z - fountain.z) <= fountain.radius;
      const hpRegen = (inFountain ? rt.unit.maxHp * 0.14 : 3.5) + (rt.redBuffTimer > 0 ? 12 : 0);
      const manaRegen = (inFountain ? p.maxMana * 0.18 : 10) + (rt.blueBuffTimer > 0 ? 32 : 0);
      rt.unit.hp = Math.min(rt.unit.maxHp, rt.unit.hp + hpRegen * dt);
      p.mana = Math.min(p.maxMana, p.mana + manaRegen * dt);
      p.gold += GAME_CONSTANTS.PASSIVE_GOLD_PER_SEC * dt;

      // Recall 8s
      if (rt.isRecalling) {
        rt.recallElapsed += dt;
        p.recallProgress = Math.min(1, rt.recallElapsed / GAME_CONSTANTS.RECALL_DURATION_SEC);
        if (rt.recallElapsed >= GAME_CONSTANTS.RECALL_DURATION_SEC) {
          rt.isRecalling = false;
          rt.recallElapsed = 0;
          p.recallProgress = 0;
          const spawn = getSpawnForTeam(rt.unit.team);
          rt.unit.x = spawn.x;
          rt.unit.z = spawn.z;
          rt.unit.hp = rt.unit.maxHp;
          p.mana = p.maxMana;
        }
      } else {
        p.recallProgress = 0;
      }

      // Auto-Attack against Champions, Minions, Jungle Monsters, Turrets, Inhibitors & Nexus!
      const champ = this.config.champions.find((c) => c.slug === p.championSlug);
      const attackRange = champ?.attackRange ?? 5.0;
      const derived = this.getPlayerDerivedStats(p, rt);

      if (rt.attackTargetId && rt.unit.stunTimer <= 0) {
        const targetUnit = this.isUnitTargetableEnemy(rt.unit.team, rt.attackTargetId);
        if (!targetUnit) {
          rt.attackTargetId = null;
        } else {
          const dx = targetUnit.x - rt.unit.x;
          const dz = targetUnit.z - rt.unit.z;
          const dist = Math.hypot(dx, dz);
          if (dist <= attackRange + targetUnit.radius) {
            rt.moveTarget = null;
            p.facing = Math.atan2(dx, dz);
            if (rt.attackCooldown <= 0) {
              rt.attackCooldown = 1 / derived.attackSpeed;
              rt.revealedTimer = Math.max(rt.revealedTimer, 2.0);
              const isCrit = Math.random() < derived.critChance;
              const rawAd = rt.unit.ad * (isCrit ? GAME_CONSTANTS.BASE_CRIT_MULTIPLIER + derived.critDamage : 1);
              const dmg = Math.round(
                computeMitigatedDamage(rawAd, 'PHYSICAL', targetUnit.armor, targetUnit.mr, {
                  flatPen: rt.unit.armorPenFlat,
                  percentPen: rt.unit.armorPenPercent,
                }),
              );
              this.spawnHomingBolt({
                casterId: id,
                team: rt.unit.team,
                kind: 'AUTO',
                x: rt.unit.x,
                z: rt.unit.z,
                targetId: targetUnit.id,
                speed: 30,
                damage: dmg,
                color: isCrit ? '#fbbf24' : rt.unit.team === 'BLUE' ? '#38bdf8' : '#fb7185',
                radius: 0.42,
                applyRedSlow: rt.redBuffTimer > 0,
              });
            }
          } else if (rt.unit.rootTimer <= 0) {
            if (!rt.moveTarget || Math.hypot(rt.moveTarget.x - targetUnit.x, rt.moveTarget.z - targetUnit.z) > 2.4) {
              this.setUnitDestination(rt, targetUnit.x, targetUnit.z);
            }
          }
        }
      }

      // Movement with A* path queue & sliding collision resolution
      if (rt.unit.stunTimer <= 0 && rt.unit.rootTimer <= 0) {
        const worldSpeed = (p.moveSpeed * (1 - rt.unit.slowMagnitude)) / 36;
        if (Math.hypot(rt.joyX, rt.joyZ) > 0.05) {
          const next = slideMove(
            rt.unit.x,
            rt.unit.z,
            rt.unit.x + rt.joyX * worldSpeed * dt,
            rt.unit.z + rt.joyZ * worldSpeed * dt,
            rt.unit.radius,
          );
          rt.unit.x = next.x;
          rt.unit.z = next.z;
          p.facing = Math.atan2(rt.joyX, rt.joyZ);
        } else if (rt.pathQueue.length > 0) {
          const wp = rt.pathQueue[0];
          const dx = wp.x - rt.unit.x;
          const dz = wp.z - rt.unit.z;
          const dist = Math.hypot(dx, dz);
          if (dist <= 0.45) {
            rt.pathQueue.shift();
            rt.moveTarget = rt.pathQueue[0] ?? null;
          } else {
            const step = Math.min(dist, worldSpeed * dt);
            const next = slideMove(
              rt.unit.x,
              rt.unit.z,
              rt.unit.x + (dx / dist) * step,
              rt.unit.z + (dz / dist) * step,
              rt.unit.radius,
            );
            // If blocked by obstacle unexpectedly, clear stale node so unit never hangs
            if (Math.hypot(next.x - rt.unit.x, next.z - rt.unit.z) < step * 0.15) {
              rt.pathQueue.shift();
              rt.moveTarget = rt.pathQueue[0] ?? null;
            } else {
              rt.unit.x = next.x;
              rt.unit.z = next.z;
              p.facing = Math.atan2(dx, dz);
            }
          }
        } else if (rt.moveTarget) {
          const dx = rt.moveTarget.x - rt.unit.x;
          const dz = rt.moveTarget.z - rt.unit.z;
          const dist = Math.hypot(dx, dz);
          if (dist <= 0.25) {
            rt.moveTarget = null;
          } else {
            const step = Math.min(dist, worldSpeed * dt);
            const next = slideMove(
              rt.unit.x,
              rt.unit.z,
              rt.unit.x + (dx / dist) * step,
              rt.unit.z + (dz / dist) * step,
              rt.unit.radius,
            );
            rt.unit.x = next.x;
            rt.unit.z = next.z;
            p.facing = Math.atan2(dx, dz);
          }
        }
      }

      p.x = rt.unit.x;
      p.z = rt.unit.z;
      p.hp = Math.round(rt.unit.hp);
      p.shield = Math.round(rt.unit.shield);
      p.inBush = findBushAt(rt.unit.x, rt.unit.z) !== null;
      p.stunned = rt.unit.stunTimer > 0;
      p.rooted = rt.unit.rootTimer > 0;
      p.silenced = rt.unit.silenceTimer > 0;
      if (rt.unit.stunTimer > 0) {
        p.ccRemaining = Number(rt.unit.stunTimer.toFixed(2));
        p.ccLabel = 'CHOÁNG';
      } else if (rt.unit.rootTimer > 0) {
        p.ccRemaining = Number(rt.unit.rootTimer.toFixed(2));
        p.ccLabel = 'TRÓI';
      } else if (rt.unit.silenceTimer > 0) {
        p.ccRemaining = Number(rt.unit.silenceTimer.toFixed(2));
        p.ccLabel = 'CÂM LẶNG';
      } else {
        p.ccRemaining = 0;
        p.ccLabel = '';
      }
      p.blueBuffTimer = Math.ceil(rt.blueBuffTimer);
      p.redBuffTimer = Math.ceil(rt.redBuffTimer);
      p.baronBuffTimer = Math.ceil(rt.baronBuffTimer);
    }
  }

  private stepMinions(dt: number) {
    for (const [id, m] of this.minionRun.entries()) {
      const ms = this.state.minions.get(id);
      if (!ms || !m.unit.alive) continue;
      m.attackCooldown = Math.max(0, m.attackCooldown - dt);

      // Acquire nearest enemy minion -> enemy champ -> enemy turret -> inhibitor -> nexus within aggro radius (9.5)
      let target: CombatUnit | null = null;
      let bestDist = 9.5;

      for (const om of this.minionRun.values()) {
        if (!om.unit.alive || om.unit.team === m.unit.team) continue;
        const d = Math.hypot(om.unit.x - m.unit.x, om.unit.z - m.unit.z);
        if (d < bestDist) {
          bestDist = d;
          target = om.unit;
        }
      }
      if (!target) {
        for (const pr of this.playerRun.values()) {
          if (!pr.unit.alive || pr.unit.team === m.unit.team) continue;
          const d = Math.hypot(pr.unit.x - m.unit.x, pr.unit.z - m.unit.z);
          if (d < bestDist) {
            bestDist = d;
            target = pr.unit;
          }
        }
      }
      if (!target) {
        for (const tr of this.turretRun.values()) {
          if (!tr.unit.alive || tr.unit.team === m.unit.team) continue;
          const d = Math.hypot(tr.unit.x - m.unit.x, tr.unit.z - m.unit.z);
          if (d < bestDist + 2) {
            bestDist = d;
            target = tr.unit;
          }
        }
      }
      if (!target) {
        for (const [iid] of this.inhibRun.entries()) {
          const u = this.isUnitTargetableEnemy(m.unit.team, iid);
          if (!u) continue;
          const d = Math.hypot(u.x - m.unit.x, u.z - m.unit.z);
          if (d < bestDist + 2) {
            bestDist = d;
            target = u;
          }
        }
      }
      if (!target) {
        for (const [nid] of this.nexusRun.entries()) {
          const u = this.isUnitTargetableEnemy(m.unit.team, nid);
          if (!u) continue;
          const d = Math.hypot(u.x - m.unit.x, u.z - m.unit.z);
          if (d < bestDist + 3) {
            bestDist = d;
            target = u;
          }
        }
      }

      if (target) {
        const dx = target.x - m.unit.x;
        const dz = target.z - m.unit.z;
        const dist = Math.hypot(dx, dz);
        ms.facing = Math.atan2(dx, dz);
        if (dist <= m.attackRange + target.radius) {
          if (m.attackCooldown <= 0) {
            m.attackCooldown = 1.15;
            const dmg = Math.round(computeMitigatedDamage(m.unit.ad, 'PHYSICAL', target.armor, target.mr));
            this.spawnHomingBolt({
              casterId: id,
              team: m.unit.team,
              kind: 'AUTO',
              x: m.unit.x,
              z: m.unit.z,
              targetId: target.id,
              speed: 22,
              damage: dmg,
              color: m.unit.team === 'BLUE' ? '#60a5fa' : '#fb7185',
              radius: 0.28,
            });
          }
        } else {
          const step = Math.min(dist, m.moveSpeed * dt);
          m.unit.x += (dx / dist) * step;
          m.unit.z += (dz / dist) * step;
        }
      } else {
        // March along lane waypoints
        const wp = m.waypoints[Math.min(m.wpIndex, m.waypoints.length - 1)];
        const dx = wp.x - m.unit.x;
        const dz = wp.z - m.unit.z;
        const dist = Math.hypot(dx, dz);
        if (dist < 2.5 && m.wpIndex < m.waypoints.length - 1) {
          m.wpIndex += 1;
        } else if (dist > 0.2) {
          const step = Math.min(dist, m.moveSpeed * dt);
          m.unit.x += (dx / dist) * step;
          m.unit.z += (dz / dist) * step;
          ms.facing = Math.atan2(dx, dz);
        }
      }

      ms.x = m.unit.x;
      ms.z = m.unit.z;
      ms.hp = Math.round(m.unit.hp);
    }
  }

  private stepMonsters(dt: number) {
    for (const [id, m] of this.monsterRun.entries()) {
      const ms = this.state.monsters.get(id);
      if (!ms) continue;

      if (!m.unit.alive) {
        m.respawnSec = Math.max(0, m.respawnSec - dt);
        ms.respawnTimer = Math.ceil(m.respawnSec);
        if (m.respawnSec <= 0) {
          m.unit.alive = true;
          m.unit.hp = m.unit.maxHp;
          m.unit.x = m.homeX;
          m.unit.z = m.homeZ;
          ms.alive = true;
          ms.hp = m.unit.maxHp;
          ms.x = m.homeX;
          ms.z = m.homeZ;
          ms.respawnTimer = 0;
        }
        continue;
      }

      m.attackCooldown = Math.max(0, m.attackCooldown - dt);
      if (m.aggroTargetId) {
        const tgt = this.playerRun.get(m.aggroTargetId)?.unit;
        const distFromHome = Math.hypot(m.unit.x - m.homeX, m.unit.z - m.homeZ);
        if (!tgt || !tgt.alive || distFromHome > 11 || Math.hypot(tgt.x - m.homeX, tgt.z - m.homeZ) > 13) {
          // Leash reset: return to camp and heal rapidly
          m.aggroTargetId = null;
        } else {
          const dx = tgt.x - m.unit.x;
          const dz = tgt.z - m.unit.z;
          const dist = Math.hypot(dx, dz);
          if (dist <= 3.2 + m.unit.radius) {
            if (m.attackCooldown <= 0) {
              m.attackCooldown = 1.25;
              const dmg = Math.round(computeMitigatedDamage(m.unit.ad, 'PHYSICAL', tgt.armor, tgt.mr));
              this.applyDirectDamage(id, tgt, dmg, 'PHYSICAL');
            }
          } else {
            const step = Math.min(dist, 5.2 * dt);
            m.unit.x += (dx / dist) * step;
            m.unit.z += (dz / dist) * step;
          }
        }
      } else {
        const dx = m.homeX - m.unit.x;
        const dz = m.homeZ - m.unit.z;
        const dist = Math.hypot(dx, dz);
        if (dist > 0.3) {
          const step = Math.min(dist, 7.0 * dt);
          m.unit.x += (dx / dist) * step;
          m.unit.z += (dz / dist) * step;
        }
        m.unit.hp = Math.min(m.unit.maxHp, m.unit.hp + m.unit.maxHp * 0.1 * dt);
      }

      ms.x = m.unit.x;
      ms.z = m.unit.z;
      ms.hp = Math.round(m.unit.hp);
    }
  }

  private stepTurrets(dt: number) {
    for (const [tid, ts] of this.state.turrets.entries()) {
      const tr = this.turretRun.get(tid);
      if (!tr || !tr.unit.alive) continue;
      ts.hp = Math.round(tr.unit.hp);
      tr.attackCooldown = Math.max(0, tr.attackCooldown - dt);

      // 1. Check LoL Champion-aggro override: if an enemy champ in range damaged an allied champ within last 2s!
      let champAggro: CombatUnit | null = null;
      for (const pr of this.playerRun.values()) {
        if (!pr.unit.alive || pr.unit.team === tr.unit.team) continue;
        if (
          this.elapsed - pr.lastDamagedEnemyChampAt <= 2.0 &&
          Math.hypot(pr.unit.x - tr.unit.x, pr.unit.z - tr.unit.z) <= ts.attackRange
        ) {
          champAggro = pr.unit;
          break;
        }
      }

      let target: CombatUnit | null = champAggro;

      // 2. Otherwise keep current target if still alive & in range
      if (!target && tr.lastTargetId) {
        const prev = this.minionRun.get(tr.lastTargetId)?.unit ?? this.playerRun.get(tr.lastTargetId)?.unit;
        if (prev && prev.alive && Math.hypot(prev.x - tr.unit.x, prev.z - tr.unit.z) <= ts.attackRange) {
          target = prev;
        }
      }

      // 3. Otherwise prioritize Minions first, then Champions!
      if (!target) {
        let bestDist = ts.attackRange;
        for (const mr of this.minionRun.values()) {
          if (!mr.unit.alive || mr.unit.team === tr.unit.team) continue;
          const d = Math.hypot(mr.unit.x - tr.unit.x, mr.unit.z - tr.unit.z);
          if (d <= bestDist) {
            bestDist = d;
            target = mr.unit;
          }
        }
        if (!target) {
          bestDist = ts.attackRange;
          for (const pr of this.playerRun.values()) {
            if (!pr.unit.alive || pr.unit.team === tr.unit.team) continue;
            const d = Math.hypot(pr.unit.x - tr.unit.x, pr.unit.z - tr.unit.z);
            if (d <= bestDist) {
              bestDist = d;
              target = pr.unit;
            }
          }
        }
        tr.consecutiveShots = 0;
      }

      if (tr.lastTargetId !== (target?.id ?? null)) {
        tr.consecutiveShots = 0;
      }
      tr.lastTargetId = target?.id ?? null;
      ts.targetId = target?.id ?? '';

      if (target && tr.attackCooldown <= 0) {
        tr.attackCooldown = 1.2;
        const isChampTarget = this.playerRun.has(target.id);
        const ramp = isChampTarget ? 1 + 0.4 * Math.min(3, tr.consecutiveShots) : 1;
        if (isChampTarget) tr.consecutiveShots += 1;
        const dmg = Math.round(
          computeMitigatedDamage(tr.unit.ad * ramp, 'PHYSICAL', target.armor, target.mr, { percentPen: 0.3 }),
        );
        this.spawnHomingBolt({
          casterId: tid,
          team: tr.unit.team,
          kind: 'TURRET',
          x: tr.unit.x,
          z: tr.unit.z,
          targetId: target.id,
          speed: 24,
          damage: dmg,
          color: tr.unit.team === 'BLUE' ? '#38bdf8' : '#ef4444',
          radius: 0.65,
        });
      }
    }
  }

  private stepInhibitorsAndWards(dt: number) {
    // Inhibitors respawn after 5 minutes (300s)
    for (const [id, ir] of this.inhibRun.entries()) {
      const is = this.state.inhibitors.get(id);
      if (!is) continue;
      if (!ir.unit.alive) {
        ir.respawnTimer = Math.max(0, ir.respawnTimer - dt);
        is.respawnTimer = Math.ceil(ir.respawnTimer);
        if (ir.respawnTimer <= 0) {
          ir.unit.alive = true;
          ir.unit.hp = ir.unit.maxHp;
          is.alive = true;
          is.hp = ir.unit.maxHp;
          is.respawnTimer = 0;
          this.broadcast('announcement', { text: `💎 Nhà lính ${ir.lane} Đội ${ir.unit.team} đã hồi sinh!` });
        }
      } else {
        is.hp = Math.round(ir.unit.hp);
      }
    }

    // Sync Nexus HP
    for (const [id, nr] of this.nexusRun.entries()) {
      const ns = this.state.nexuses.get(id);
      if (ns && nr.unit.alive) ns.hp = Math.round(nr.unit.hp);
    }

    // Tick Wards
    for (const [wid, w] of this.state.wards.entries()) {
      w.remainingSec -= dt;
      if (w.remainingSec <= 0) this.state.wards.delete(wid);
    }
  }

  private spawnHomingBolt(opts: {
    casterId: string;
    team: TeamId;
    kind: 'AUTO' | 'TURRET';
    x: number;
    z: number;
    targetId: string;
    speed: number;
    damage: number;
    color: string;
    radius: number;
    applyRedSlow?: boolean;
  }) {
    const id = nextId(opts.kind === 'TURRET' ? 'tshot' : 'auto');
    this.projectiles.push({
      id,
      casterId: opts.casterId,
      team: opts.team,
      kind: opts.kind,
      x: opts.x,
      z: opts.z,
      dirX: 1,
      dirZ: 0,
      speed: opts.speed,
      remainingRange: 30,
      radius: opts.radius,
      color: opts.color,
      effects: [],
      rank: 1,
      homingTargetId: opts.targetId,
      directDamage: opts.damage,
      directDamageType: 'PHYSICAL',
      applyRedSlow: opts.applyRedSlow,
    });
    const ps = new ProjectileSchema();
    ps.id = id;
    ps.team = opts.team;
    ps.kind = opts.kind;
    ps.x = opts.x;
    ps.z = opts.z;
    ps.color = opts.color;
    ps.radius = opts.radius;
    this.state.projectiles.set(id, ps);
  }

  private applyDirectDamage(sourceId: string, target: CombatUnit, amount: number, damageType: 'PHYSICAL' | 'MAGIC' | 'TRUE') {
    if (!target.alive) return;
    let rem = amount;
    if (target.shield > 0) {
      const abs = Math.min(target.shield, rem);
      target.shield -= abs;
      rem -= abs;
    }
    target.hp = Math.max(0, target.hp - rem);
    // Lifesteal for player attackers
    const srcPr = this.playerRun.get(sourceId);
    if (srcPr && srcPr.unit.alive && srcPr.unit.lifesteal > 0 && amount > 0) {
      srcPr.unit.hp = Math.min(srcPr.unit.maxHp, srcPr.unit.hp + Math.round(amount * srcPr.unit.lifesteal));
    }

    this.handleCombatEvent({
      kind: 'DAMAGE',
      sourceId,
      targetId: target.id,
      amount,
      damageType,
      x: target.x,
      z: target.z,
    });

    if (target.hp <= 0) {
      target.alive = false;
      this.handleCombatEvent({ kind: 'KILL', sourceId, targetId: target.id, x: target.x, z: target.z });
    }
  }

  private stepProjectiles(dt: number) {
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const proj = this.projectiles[i];
      let hit = false;

      if (proj.homingTargetId) {
        const target =
          this.playerRun.get(proj.homingTargetId)?.unit ??
          this.minionRun.get(proj.homingTargetId)?.unit ??
          this.monsterRun.get(proj.homingTargetId)?.unit ??
          this.turretRun.get(proj.homingTargetId)?.unit ??
          this.inhibRun.get(proj.homingTargetId)?.unit ??
          this.nexusRun.get(proj.homingTargetId)?.unit;

        if (!target || !target.alive) {
          hit = true;
        } else {
          const dx = target.x - proj.x;
          const dz = target.z - proj.z;
          const dist = Math.hypot(dx, dz);
          const step = proj.speed * dt;
          if (dist <= step + target.radius) {
            hit = true;
            if (proj.applyRedSlow) {
              target.slowTimer = Math.max(target.slowTimer, 1.5);
              target.slowMagnitude = Math.max(target.slowMagnitude, 0.2);
            }
            this.applyDirectDamage(proj.casterId, target, proj.directDamage ?? 0, proj.directDamageType ?? 'PHYSICAL');
          } else {
            proj.x += (dx / dist) * step;
            proj.z += (dz / dist) * step;
          }
        }
      } else {
        const step = proj.speed * dt;
        proj.x += proj.dirX * step;
        proj.z += proj.dirZ * step;
        proj.remainingRange -= step;

        const caster = this.playerRun.get(proj.casterId)?.unit;
        const candidates = this.collectDamageableUnitsForTeam(proj.team);
        for (const u of candidates) {
          if (!u.alive || u.team === proj.team) continue;
          if (Math.hypot(u.x - proj.x, u.z - proj.z) <= proj.radius + u.radius) {
            if (caster) {
              for (const ev of applyEffectPipeline(caster, u, proj.effects, proj.rank, proj.x, proj.z)) {
                this.handleCombatEvent(ev);
              }
            }
            hit = true;
            break;
          }
        }
        if (proj.remainingRange <= 0) hit = true;
      }

      const ps = this.state.projectiles.get(proj.id);
      if (hit) {
        this.state.projectiles.delete(proj.id);
        this.projectiles.splice(i, 1);
      } else if (ps) {
        ps.x = proj.x;
        ps.z = proj.z;
      }
    }
  }

  private stepZones(dt: number) {
    for (let i = this.zones.length - 1; i >= 0; i--) {
      const z = this.zones[i];
      z.remainingSec -= dt;
      z.nextPulseSec -= dt;
      if (z.nextPulseSec <= 0 && z.effects.length > 0) {
        z.nextPulseSec += z.pulseIntervalSec;
        const caster = this.playerRun.get(z.casterId)?.unit;
        if (caster) {
          const allUnits = this.collectDamageableUnitsForTeam(z.team);
          for (const u of allUnits) {
            if (!u.alive) continue;
            if (Math.hypot(u.x - z.x, u.z - z.z) <= z.radius + u.radius) {
              for (const ev of applyEffectPipeline(caster, u, z.effects, z.rank, z.x, z.z)) {
                this.handleCombatEvent(ev);
              }
            }
          }
        }
      }
      if (z.remainingSec <= 0) {
        this.state.zones.delete(z.id);
        this.zones.splice(i, 1);
      }
    }
  }

  /**
   * True Authoritative Server-Side Fog of War:
   * Builds per-team vision sources (champions, minions, wards, alive structures) and adds/removes
   * players, minions, monsters, and wards in each client's Colyseus StateView so hidden enemies
   * are NEVER sent over WebSocket!
   */
  private updateVisionViews() {
    const sources: VisionSource[] = [];

    for (const pr of this.playerRun.values()) {
      if (pr.unit.alive) {
        sources.push({ team: pr.unit.team, x: pr.unit.x, z: pr.unit.z, radius: GAME_CONSTANTS.VISION_CHAMPION_RADIUS });
      }
    }
    for (const mr of this.minionRun.values()) {
      if (mr.unit.alive) sources.push({ team: mr.unit.team, x: mr.unit.x, z: mr.unit.z, radius: 8.5 });
    }
    for (const w of this.state.wards.values()) {
      sources.push({ team: w.team as TeamId, x: w.x, z: w.z, radius: GAME_CONSTANTS.VISION_WARD_RADIUS });
    }
    for (const t of this.state.turrets.values()) {
      if (t.alive) sources.push({ team: t.team as TeamId, x: t.x, z: t.z, radius: 12 });
    }
    for (const team of ['BLUE', 'RED'] as const) {
      const f = MAP_DATA.fountains[team];
      sources.push({ team, x: f.x, z: f.z, radius: 22 });
    }

    for (const client of this.clients) {
      if (!client.view) continue;
      const myRt = this.playerRun.get(client.sessionId);
      const team: TeamId = myRt?.unit.team ?? 'BLUE';

      // Filter Players
      for (const [pid, ps] of this.state.players.entries()) {
        const pr = this.playerRun.get(pid);
        const visible =
          pid === client.sessionId ||
          isVisibleToTeam(
            { team: (pr?.unit.team ?? 'BLUE') as TeamId, x: ps.x, z: ps.z, revealedTimer: pr?.revealedTimer },
            team,
            sources,
          );
        if (visible) client.view.add(ps);
        else client.view.remove(ps);
      }

      // Filter Minions
      for (const ms of this.state.minions.values()) {
        const visible = isVisibleToTeam({ team: ms.team as TeamId, x: ms.x, z: ms.z }, team, sources);
        if (visible) client.view.add(ms);
        else client.view.remove(ms);
      }

      // Filter Neutral Jungle Monsters
      for (const mon of this.state.monsters.values()) {
        const visible = isVisibleToTeam({ team: 'NEUTRAL', x: mon.x, z: mon.z }, team, sources);
        if (visible) client.view.add(mon);
        else client.view.remove(mon);
      }

      // Filter Wards (own team wards visible)
      for (const w of this.state.wards.values()) {
        if (w.team === team) client.view.add(w);
        else client.view.remove(w);
      }
    }
  }
}
