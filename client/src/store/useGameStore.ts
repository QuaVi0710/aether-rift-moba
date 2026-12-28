import { create } from 'zustand';
import type {
  AnnouncerEventPayload,
  ChampionRole,
  ControlMode,
  GameConfigSnapshot,
  GraphicsPreset,
  ResourceType,
  SkillSlot,
  SummonerSpellId,
} from '@moba/shared';

export type CastMode = 'QUICK' | 'NORMAL';
export type TargetPriority = 'CHAMPION' | 'MINION' | 'TURRET';

export interface KillFeedItem {
  id: number;
  event: AnnouncerEventPayload;
  createdAt: number;
}

export interface AllyPortraitHud {
  id: string;
  name: string;
  slug: string;
  level: number;
  hp: number;
  maxHp: number;
  alive: boolean;
  respawnTimer: number;
  ultReady: boolean;
}

export interface ScoreboardPlayerHud {
  id: string;
  name: string;
  team: 'BLUE' | 'RED';
  championSlug: string;
  championName: string;
  isBot: boolean;
  level: number;
  kills: number;
  deaths: number;
  assists: number;
  cs: number;
  gold: number;
  items: string[];
  spell1: SummonerSpellId;
  spell2: SummonerSpellId;
  alive: boolean;
  respawnTimer: number;
}

export interface FloatingCombatText {
  id: number;
  text: string;
  x: number;
  y: number;
  kind: 'PHYSICAL' | 'MAGIC' | 'TRUE' | 'CRIT' | 'HEAL' | 'SHIELD';
  createdAt: number;
}

export interface EnemyPreview {
  id: string;
  name: string;
  kind: 'CHAMPION' | 'MINION';
  hp: number;
  maxHp: number;
  x: number;
  z: number;
  color: string;
}

export interface ActiveSkillUi {
  slot: 'Q' | 'W' | 'E' | 'R';
  name: string;
  description: string;
  color: string;
  cost: number;
  maxRank: number;
}

export interface HudSnapshot {
  connected: boolean;
  configVersion: number;
  championSlug: string;
  championName: string;
  championTitle: string;
  championRole: ChampionRole;
  resourceType: ResourceType;
  passiveName: string;
  passiveDescription: string;
  alive: boolean;
  respawnTimer: number;
  level: number;
  xp: number;
  xpToNext: number;
  skillPoints: number;
  hp: number;
  maxHp: number;
  shield: number;
  mana: number;
  maxMana: number;
  ad: number;
  ap: number;
  armor: number;
  mr: number;
  attackSpeed: number;
  critChance: number;
  abilityHaste: number;
  moveSpeed: number;
  gold: number;
  kills: number;
  deaths: number;
  assists: number;
  cs: number;
  blueKills: number;
  redKills: number;
  matchTimeSec: number;
  fps: number;
  inBush: boolean;
  inEnemyTurretRange: boolean;
  recallProgress: number;
  playerX: number;
  playerZ: number;
  cameraX: number;
  cameraZ: number;
  skillsUi: Record<'Q' | 'W' | 'E' | 'R', ActiveSkillUi>;
  skillRanks: Record<'Q' | 'W' | 'E' | 'R', number>;
  skillCooldowns: Record<'Q' | 'W' | 'E' | 'R', number>;
  summonerSpells: [SummonerSpellId, SummonerSpellId];
  summonerCooldowns: [number, number];
  lockedTargetId: string | null;
  enemies: EnemyPreview[];
  allies: AllyPortraitHud[];
  scoreboard: ScoreboardPlayerHud[];
  availableChampions: Array<{ slug: string; name: string; title: string; role: string; color: string }>;
  // Phase 3 MOBA Loop state
  myTeam: 'BLUE' | 'RED';
  ownedItemIds: string[];
  wardCd: number;
  blueBuffTimer: number;
  redBuffTimer: number;
  baronBuffTimer: number;
  blueDragons: number;
  redDragons: number;
  winnerTeam: '' | 'BLUE' | 'RED';
  announcement: string | null;
  minimapUnits: Array<{ id: string; team: 'BLUE' | 'RED' | 'NEUTRAL'; kind: 'MINION' | 'MONSTER' | 'WARD' | 'CHAMP'; x: number; z: number; slug?: string }>;
}

export interface GameStoreState {
  controlMode: ControlMode;
  castMode: CastMode;
  graphicsPreset: GraphicsPreset;
  sfxVolume: number;
  sfxMuted: boolean;
  cameraLocked: boolean;
  settingsOpen: boolean;
  scoreboardOpen: boolean;
  shopOpen: boolean;
  pendingSkillSlot: Exclude<SkillSlot, 'PASSIVE'> | null;
  attackMoveActive: boolean;
  targetPriority: TargetPriority;
  pingNotice: string | null;
  gameConfig: GameConfigSnapshot | null;

  hud: HudSnapshot;
  floatingTexts: FloatingCombatText[];
  announcerQueue: AnnouncerEventPayload[];
  killFeed: KillFeedItem[];

  setControlMode: (mode: ControlMode) => void;
  setCastMode: (mode: CastMode) => void;
  setGraphicsPreset: (preset: GraphicsPreset) => void;
  setSfxVolume: (vol: number) => void;
  setSfxMuted: (muted: boolean) => void;
  setCameraLocked: (locked: boolean) => void;
  toggleSettings: (open?: boolean) => void;
  setScoreboardOpen: (open: boolean) => void;
  toggleShop: (open?: boolean) => void;
  setPendingSkillSlot: (slot: Exclude<SkillSlot, 'PASSIVE'> | null) => void;
  setAttackMoveActive: (active: boolean) => void;
  setTargetPriority: (priority: TargetPriority) => void;
  setGameConfig: (cfg: GameConfigSnapshot) => void;
  showPing: (msg: string) => void;
  syncHud: (partial: Partial<HudSnapshot>) => void;
  pushFloatingText: (entry: Omit<FloatingCombatText, 'id' | 'createdAt'>) => void;
  pruneFloatingTexts: (now: number) => void;
  pushAnnouncerEvent: (ev: AnnouncerEventPayload) => void;
  shiftAnnouncerBanner: () => void;
  pruneKillFeed: (now: number) => void;
}

function detectInitialControlMode(): ControlMode {
  if (typeof window === 'undefined') return 'PC';
  const coarse = window.matchMedia?.('(pointer: coarse)').matches ?? false;
  return coarse || window.innerWidth <= 920 ? 'MOBILE' : 'PC';
}

let nextTextId = 1;
let pingTimer: number | null = null;

export const useGameStore = create<GameStoreState>((set) => ({
  controlMode: detectInitialControlMode(),
  castMode: 'QUICK',
  graphicsPreset: 'HIGH',
  sfxVolume: 0.55,
  sfxMuted: false,
  cameraLocked: true,
  settingsOpen: false,
  scoreboardOpen: false,
  shopOpen: false,
  pendingSkillSlot: null,
  attackMoveActive: false,
  targetPriority: 'CHAMPION',
  pingNotice: null,
  gameConfig: null,

  hud: {
    connected: false,
    configVersion: 0,
    championSlug: 'kaelen',
    championName: 'Kaelen',
    championTitle: 'Hộ Vệ Aether',
    championRole: 'FIGHTER',
    resourceType: 'MANA',
    passiveName: 'Cộng Hưởng Aether',
    passiveDescription: 'Tung chiêu giúp tăng Sức Mạnh Công Kích và Tốc Độ Đánh trong thời gian ngắn.',
    alive: true,
    respawnTimer: 0,
    level: 6,
    xp: 180,
    xpToNext: 680,
    skillPoints: 2,
    hp: 1020,
    maxHp: 1020,
    shield: 0,
    mana: 520,
    maxMana: 520,
    ad: 82,
    ap: 65,
    armor: 52,
    mr: 40,
    attackSpeed: 0.72,
    critChance: 0,
    abilityHaste: 0,
    moveSpeed: 345,
    gold: 1450,
    kills: 0,
    deaths: 0,
    assists: 0,
    cs: 0,
    blueKills: 0,
    redKills: 0,
    matchTimeSec: 0,
    fps: 60,
    inBush: false,
    inEnemyTurretRange: false,
    recallProgress: 0,
    playerX: 64,
    playerZ: 64,
    cameraX: 64,
    cameraZ: 64,
    skillsUi: {
      Q: { slot: 'Q', name: 'Thương Quang Aether', description: 'Phóng mũi thương năng lượng gây sát thương phép.', color: '#38bdf8', cost: 45, maxRank: 5 },
      W: { slot: 'W', name: 'Xung Kích Tinh Tú', description: 'Lướt về trước và tạo Lá Chắn ma pháp.', color: '#818cf8', cost: 50, maxRank: 5 },
      E: { slot: 'E', name: 'Vòng Chấn Động', description: 'Sóng xung kích gây sát thương và Làm Chậm.', color: '#f59e0b', cost: 60, maxRank: 5 },
      R: { slot: 'R', name: 'Hội Tụ Thái Dương', description: 'Triệu hồi vùng bão ánh sáng gây sát thương phép.', color: '#fbbf24', cost: 100, maxRank: 3 },
    },
    skillRanks: { Q: 2, W: 1, E: 1, R: 1 },
    skillCooldowns: { Q: 0, W: 0, E: 0, R: 0 },
    summonerSpells: ['FLASH', 'HEAL'],
    summonerCooldowns: [0, 0],
    lockedTargetId: null,
    enemies: [],
    allies: [],
    scoreboard: [],
    availableChampions: [{ slug: 'kaelen', name: 'Kaelen', title: 'Hộ Vệ Aether', role: 'FIGHTER', color: '#38bdf8' }],
    myTeam: 'BLUE',
    ownedItemIds: [],
    wardCd: 0,
    blueBuffTimer: 0,
    redBuffTimer: 0,
    baronBuffTimer: 0,
    blueDragons: 0,
    redDragons: 0,
    winnerTeam: '',
    announcement: null,
    minimapUnits: [],
  },
  floatingTexts: [],
  announcerQueue: [],
  killFeed: [],

  setControlMode: (controlMode) => set({ controlMode }),
  setCastMode: (castMode) => set({ castMode }),
  setGraphicsPreset: (graphicsPreset) => set({ graphicsPreset }),
  setSfxVolume: (sfxVolume) => set({ sfxVolume: Math.max(0, Math.min(1, sfxVolume)) }),
  setSfxMuted: (sfxMuted) => set({ sfxMuted }),
  setCameraLocked: (cameraLocked) => set({ cameraLocked }),
  toggleSettings: (open) => set((s) => ({ settingsOpen: open ?? !s.settingsOpen })),
  setScoreboardOpen: (scoreboardOpen) => set({ scoreboardOpen }),
  toggleShop: (open) => set((s) => ({ shopOpen: open ?? !s.shopOpen })),
  setPendingSkillSlot: (pendingSkillSlot) => set({ pendingSkillSlot }),
  setAttackMoveActive: (attackMoveActive) => set({ attackMoveActive }),
  setTargetPriority: (targetPriority) => set({ targetPriority }),
  setGameConfig: (gameConfig) => set({ gameConfig }),
  showPing: (msg) => {
    if (pingTimer !== null) window.clearTimeout(pingTimer);
    set({ pingNotice: msg });
    pingTimer = window.setTimeout(() => set({ pingNotice: null }), 2200);
  },
  syncHud: (partial) => set((s) => ({ hud: { ...s.hud, ...partial } })),
  pushFloatingText: (entry) =>
    set((s) => ({
      floatingTexts: [
        ...s.floatingTexts.slice(-24),
        { ...entry, id: nextTextId++, createdAt: performance.now() },
      ],
    })),
  pruneFloatingTexts: (now) =>
    set((s) => {
      const next = s.floatingTexts.filter((t) => now - t.createdAt < 950);
      return next.length === s.floatingTexts.length ? s : { floatingTexts: next };
    }),
  pushAnnouncerEvent: (ev) =>
    set((s) => ({
      announcerQueue: [...s.announcerQueue.slice(-4), ev],
      killFeed: ev.showInKillFeed
        ? [{ id: ev.id, event: ev, createdAt: performance.now() }, ...s.killFeed].slice(0, 5)
        : s.killFeed,
    })),
  shiftAnnouncerBanner: () =>
    set((s) => ({
      announcerQueue: s.announcerQueue.slice(1),
    })),
  pruneKillFeed: (now) =>
    set((s) => {
      const next = s.killFeed.filter((item) => now - item.createdAt < 6000);
      return next.length === s.killFeed.length ? s : { killFeed: next };
    }),
}));
