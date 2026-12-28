import type {
  BotDifficulty,
  CC_TYPES,
  ChampionRole,
  ItemTier,
  LaneId,
  ResourceType,
  SummonerSpellId,
} from './constants.ts';

type CcType = (typeof CC_TYPES)[number];

/** Canonical local WebP icon URLs served by both Client and Admin CMS. */
export const FALLBACK_ICONS = {
  champion: '/assets/icons/champions/kaelen.webp',
  championCircle: '/assets/icons/champions/kaelen_circle.webp',
  skill: '/assets/icons/skills/kaelen_q.webp',
  spell: '/assets/icons/spells/flash.webp',
  item: '/assets/icons/items/iron-blade.webp',
} as const;

export function getChampionIconUrl(slug: string): string {
  return `/assets/icons/champions/${slug || 'kaelen'}.webp`;
}

export function getChampionCircleIconUrl(slug: string): string {
  return `/assets/icons/champions/${slug || 'kaelen'}_circle.webp`;
}

export function getSkillIconUrl(championSlug: string, slot: string): string {
  return `/assets/icons/skills/${(championSlug || 'kaelen').toLowerCase()}_${(slot || 'q').toLowerCase()}.webp`;
}

export function getSpellIconUrl(spellId: string): string {
  return `/assets/icons/spells/${(spellId || 'flash').toLowerCase()}.webp`;
}

export function getItemIconUrl(slug: string): string {
  return `/assets/icons/items/${slug || 'iron-blade'}.webp`;
}

export const ROLE_VI: Record<ChampionRole, string> = {
  FIGHTER: 'Đấu Sĩ',
  MAGE: 'Pháp Sư',
  MARKSMAN: 'Xạ Thủ',
  ASSASSIN: 'Sát Thủ',
  TANK: 'Đỡ Đòn',
  SUPPORT: 'Hỗ Trợ',
};

export const LANE_VI: Record<LaneId, string> = {
  TOP: 'Đường Trên',
  JUNGLE: 'Đi Rừng',
  MID: 'Đường Giữa',
  BOT: 'Đường Dưới',
  SUPPORT: 'Hỗ Trợ',
};

export const RESOURCE_VI: Record<ResourceType, string> = {
  MANA: 'Năng Lượng',
  ENERGY: 'Nội Năng',
  NONE: 'Không dùng',
};

export const ITEM_TIER_VI: Record<ItemTier, string> = {
  BASIC: 'Cơ Bản',
  EPIC: 'Cao Cấp',
  LEGENDARY: 'Huyền Thoại',
  MYTHIC: 'Thần Thoại',
  CONSUMABLE: 'Tiêu Hao',
  TRINKET: 'Phụ Kiện',
};

export const BOT_DIFF_VI: Record<BotDifficulty, string> = {
  EASY: 'Dễ',
  MEDIUM: 'Trung Bình',
  HARD: 'Khó',
};

export const CC_VI: Record<CcType, string> = {
  STUN: 'CHOÁNG',
  ROOT: 'TRÓI',
  SLOW: 'LÀM CHẬM',
  KNOCKUP: 'HẤT TUNG',
  SILENCE: 'CÂM LẶNG',
  KNOCKBACK: 'ĐẨY LÙI',
};

export const STAT_VI: Record<string, string> = {
  hp: 'Máu',
  resource: 'Năng Lượng',
  ad: 'Sức Mạnh Công Kích',
  ap: 'Sức Mạnh Phép Thuật',
  armor: 'Giáp',
  mr: 'Kháng Phép',
  attackSpeed: 'Tốc Độ Đánh',
  critChance: 'Tỉ Lệ Chí Mạng',
  critDamage: 'Sát Thương Chí Mạng',
  abilityHaste: 'Điểm Hồi Kỹ Năng',
  moveSpeed: 'Tốc Độ Di Chuyển',
  moveSpeedPercent: '% Tốc Độ Di Chuyển',
  lifesteal: 'Hút Máu',
  omnivamp: 'Hút Máu Toàn Phần',
  armorPenFlat: 'Sát Lực (Xuyên Giáp)',
  armorPenPercent: '% Xuyên Giáp',
  magicPenFlat: 'Xuyên Kháng Phép',
  magicPenPercent: '% Xuyên Kháng Phép',
  tenacity: 'Kháng Hiệu Ứng',
};

export const SUMMONER_VI: Record<SummonerSpellId, { name: string; short: string; desc: string; color: string }> = {
  FLASH: {
    name: 'Tốc Biến',
    short: 'TB',
    desc: 'Dịch chuyển tức thời một đoạn ngắn theo hướng chỉ định (vượt được tường).',
    color: '#fbbf24',
  },
  IGNITE: {
    name: 'Thiêu Đốt',
    short: 'TĐ',
    desc: 'Thiêu đốt tướng địch gây sát thương chuẩn trong tầm gần.',
    color: '#f97316',
  },
  HEAL: {
    name: 'Hồi Máu',
    short: 'HM',
    desc: 'Hồi lại lượng máu tức thì và tăng mạnh tốc độ di chuyển trong 2.5 giây.',
    color: '#22c55e',
  },
  SMITE: {
    name: 'Trừng Phạt',
    short: 'TP',
    desc: 'Gây sát thương chuẩn cực lớn lên quái rừng, Rồng Nguyên Tố hoặc Baron.',
    color: '#eab308',
  },
  GHOST: {
    name: 'Tốc Hành',
    short: 'TH',
    desc: 'Tăng mạnh tốc độ di chuyển trong 8 giây để truy đuổi hoặc rút lui.',
    color: '#38bdf8',
  },
  EXHAUST: {
    name: 'Kiệt Sức',
    short: 'KS',
    desc: 'Làm chậm nặng tướng địch trong 3 giây.',
    color: '#a855f7',
  },
};

export interface RecommendedItemEntry {
  slug: string;
  tag: string;
}

export interface RoleRecommendedBuild {
  starter: RecommendedItemEntry[];
  boots: RecommendedItemEntry[];
  core: RecommendedItemEntry[];
  situational: RecommendedItemEntry[];
}

/** 1:1 LoL Recommended Shop Builds mapped cleanly by Champion Role. */
export const RECOMMENDED_BUILDS: Record<ChampionRole, RoleRecommendedBuild> = {
  FIGHTER: {
    starter: [
      { slug: 'iron-blade', tag: 'Khởi đầu chuẩn' },
      { slug: 'health-vial', tag: 'Hồi phục đi đường' },
    ],
    boots: [
      { slug: 'traveler-boots', tag: 'Cơ động sớm' },
      { slug: 'berserker-greaves', tag: 'Tăng tốc đánh' },
    ],
    core: [
      { slug: 'aether-cleaver', tag: 'Hiệu quả cao' },
      { slug: 'obsidian-aegis', tag: 'Chống chịu giao tranh' },
      { slug: 'eclipse-stiletto', tag: 'Xuyên giáp mạnh' },
    ],
    situational: [
      { slug: 'warden-mail', tag: 'Chống sát thương vật lý' },
      { slug: 'null-cloak', tag: 'Chống sát thương phép' },
      { slug: 'infinity-edgeblade', tag: 'Tối đa sát thương' },
    ],
  },
  MAGE: {
    starter: [
      { slug: 'arcane-tome', tag: 'Tăng sát thương phép' },
      { slug: 'health-vial', tag: 'Hồi phục đi đường' },
    ],
    boots: [
      { slug: 'traveler-boots', tag: 'Cơ động đảo đường' },
    ],
    core: [
      { slug: 'crown-of-prisms', tag: 'Hiệu quả cao' },
      { slug: 'verdant-censer', tag: 'Hồi chiêu & Hồi máu' },
      { slug: 'lost-codex', tag: 'Bổ sung năng lượng' },
    ],
    situational: [
      { slug: 'null-cloak', tag: 'Chống Pháp Sư địch' },
      { slug: 'warden-mail', tag: 'Chống Sát Thủ vật lý' },
      { slug: 'obsidian-aegis', tag: 'Kháng hiệu ứng' },
    ],
  },
  MARKSMAN: {
    starter: [
      { slug: 'iron-blade', tag: 'Hỗ trợ ăn lính' },
      { slug: 'health-vial', tag: 'Hồi phục đi đường' },
    ],
    boots: [
      { slug: 'berserker-greaves', tag: 'Hiệu quả cao' },
    ],
    core: [
      { slug: 'gale-reaver', tag: 'Hiệu quả cao' },
      { slug: 'infinity-edgeblade', tag: 'Tối đa chí mạng' },
      { slug: 'aether-cleaver', tag: 'Xuyên giáp Đỡ Đòn' },
    ],
    situational: [
      { slug: 'eclipse-stiletto', tag: 'Sát lực & Tốc chạy' },
      { slug: 'obsidian-aegis', tag: 'Sống sót giao tranh' },
      { slug: 'null-cloak', tag: 'Chống sát thương phép' },
    ],
  },
  ASSASSIN: {
    starter: [
      { slug: 'iron-blade', tag: 'Áp lực đầu trận' },
      { slug: 'health-vial', tag: 'Hồi phục đi đường' },
    ],
    boots: [
      { slug: 'traveler-boots', tag: 'Đảo đường nhanh' },
      { slug: 'berserker-greaves', tag: 'Tốc độ ra đòn' },
    ],
    core: [
      { slug: 'eclipse-stiletto', tag: 'Hiệu quả cao' },
      { slug: 'aether-cleaver', tag: 'Hồi chiêu & Xuyên giáp' },
      { slug: 'infinity-edgeblade', tag: 'Dồn sát thương' },
    ],
    situational: [
      { slug: 'gale-reaver', tag: 'Hút máu tay đôi' },
      { slug: 'null-cloak', tag: 'Chống sốc phép' },
      { slug: 'obsidian-aegis', tag: 'Kháng hiệu ứng' },
    ],
  },
  TANK: {
    starter: [
      { slug: 'ruby-gem', tag: 'Chống chịu đầu trận' },
      { slug: 'health-vial', tag: 'Hồi phục đi đường' },
    ],
    boots: [
      { slug: 'traveler-boots', tag: 'Mở giao tranh' },
    ],
    core: [
      { slug: 'obsidian-aegis', tag: 'Hiệu quả cao' },
      { slug: 'aether-cleaver', tag: 'Máu & Xuyên giáp' },
      { slug: 'warden-mail', tag: 'Chống sát thương vật lý' },
    ],
    situational: [
      { slug: 'null-cloak', tag: 'Chống sát thương phép' },
      { slug: 'kindled-heart', tag: 'Tăng máu & Hồi chiêu' },
      { slug: 'verdant-censer', tag: 'Hồi máu đồng đội' },
    ],
  },
  SUPPORT: {
    starter: [
      { slug: 'arcane-tome', tag: 'Cấu rỉa & Bảo kê' },
      { slug: 'health-vial', tag: 'Hồi phục đi đường' },
    ],
    boots: [
      { slug: 'traveler-boots', tag: 'Kiểm soát tầm nhìn' },
    ],
    core: [
      { slug: 'verdant-censer', tag: 'Hiệu quả cao' },
      { slug: 'crown-of-prisms', tag: 'Tăng sát thương phép' },
      { slug: 'obsidian-aegis', tag: 'Chống chịu bảo kê' },
    ],
    situational: [
      { slug: 'kindled-heart', tag: 'Điểm hồi kỹ năng' },
      { slug: 'warden-mail', tag: 'Chống sát thương vật lý' },
      { slug: 'null-cloak', tag: 'Chống sát thương phép' },
    ],
  },
};

export interface AnnouncerEventPayload {
  id: number;
  category: 'GAME' | 'KILL' | 'MULTI' | 'STREAK' | 'SHUTDOWN' | 'ACE' | 'STRUCTURE' | 'OBJECTIVE';
  headline: string;
  subtitle?: string;
  killerSlug?: string;
  killerName?: string;
  killerTeam?: 'BLUE' | 'RED' | 'NEUTRAL';
  victimSlug?: string;
  victimName?: string;
  victimTeam?: 'BLUE' | 'RED' | 'NEUTRAL';
  assistSlugs?: string[];
  bountyGold?: number;
  iconKind?: 'SWORD' | 'TURRET' | 'INHIB' | 'DRAGON' | 'BARON' | 'MINION';
  showInKillFeed?: boolean;
}
