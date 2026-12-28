import { GAME_CONSTANTS, type LaneId, type TeamId } from './constants.ts';
import { resolveNavCollision } from './navigation.ts';

export interface Vec2 {
  x: number;
  z: number;
}

export interface TurretSpec {
  id: string;
  team: TeamId;
  lane: 'TOP' | 'MID' | 'BOT' | 'NEXUS';
  tier: 'OUTER' | 'INNER' | 'INHIBITOR' | 'NEXUS';
  x: number;
  z: number;
  attackRange: number;
}

export interface InhibitorSpec {
  id: string;
  team: TeamId;
  lane: 'TOP' | 'MID' | 'BOT';
  x: number;
  z: number;
}

export interface JungleCampSpec {
  id: string;
  kind: 'BLUE_BUFF' | 'RED_BUFF' | 'WOLVES' | 'RAPTORS' | 'GROMP' | 'KRUGS' | 'DRAGON' | 'BARON';
  team: TeamId | 'NEUTRAL';
  x: number;
  z: number;
  radius: number;
}

export interface BushSpec {
  id: string;
  x: number;
  z: number;
  radius: number;
}

export interface ObstacleCircle {
  x: number;
  z: number;
  radius: number;
}

const S = GAME_CONSTANTS.MAP_SIZE; // 150
const mirror = (p: Vec2): Vec2 => ({ x: S - p.x, z: S - p.z });

const BLUE_TURRET_DEFS: Array<Omit<TurretSpec, 'id' | 'team' | 'attackRange'>> = [
  // Top lane
  { lane: 'TOP', tier: 'OUTER', x: 14, z: 102 },
  { lane: 'TOP', tier: 'INNER', x: 16, z: 66 },
  { lane: 'TOP', tier: 'INHIBITOR', x: 14, z: 42 },
  // Mid lane
  { lane: 'MID', tier: 'OUTER', x: 58, z: 58 },
  { lane: 'MID', tier: 'INNER', x: 46, z: 46 },
  { lane: 'MID', tier: 'INHIBITOR', x: 35, z: 35 },
  // Bot lane
  { lane: 'BOT', tier: 'OUTER', x: 102, z: 14 },
  { lane: 'BOT', tier: 'INNER', x: 66, z: 16 },
  { lane: 'BOT', tier: 'INHIBITOR', x: 42, z: 14 },
  // Nexus twin turrets
  { lane: 'NEXUS', tier: 'NEXUS', x: 18, z: 24 },
  { lane: 'NEXUS', tier: 'NEXUS', x: 24, z: 18 },
];

const BLUE_INHIB_DEFS: Array<Omit<InhibitorSpec, 'id' | 'team'>> = [
  { lane: 'TOP', x: 14, z: 34 },
  { lane: 'MID', x: 30, z: 30 },
  { lane: 'BOT', x: 34, z: 14 },
];

const BLUE_CAMPS: Array<Omit<JungleCampSpec, 'id' | 'team'>> = [
  { kind: 'BLUE_BUFF', x: 38, z: 78, radius: 5.5 },
  { kind: 'GROMP', x: 24, z: 82, radius: 4.2 },
  { kind: 'WOLVES', x: 38, z: 62, radius: 4.5 },
  { kind: 'RAPTORS', x: 68, z: 50, radius: 4.5 },
  { kind: 'RED_BUFF', x: 76, z: 38, radius: 5.5 },
  { kind: 'KRUGS', x: 84, z: 26, radius: 4.2 },
];

const BLUE_BUSHES: Array<{ x: number; z: number; radius: number }> = [
  // Top lane bushes
  { x: 10, z: 118, radius: 3.4 },
  { x: 10, z: 127, radius: 3.4 },
  { x: 22, z: 112, radius: 3.2 },
  // Mid lane river bushes
  { x: 64, z: 84, radius: 3.2 },
  { x: 84, z: 64, radius: 3.2 },
  // Bot lane bushes
  { x: 118, z: 10, radius: 3.4 },
  { x: 127, z: 10, radius: 3.4 },
  { x: 112, z: 22, radius: 3.2 },
  // Jungle bushes
  { x: 46, z: 78, radius: 3.0 },
  { x: 74, z: 46, radius: 3.0 },
  { x: 53, z: 97, radius: 3.2 },
];

export const MAP_DATA = {
  size: S,
  fountains: {
    BLUE: { x: 8, z: 8, radius: 8.5 },
    RED: { x: S - 8, z: S - 8, radius: 8.5 },
  },
  nexuses: {
    BLUE: { x: 16, z: 16, radius: 4.2 },
    RED: { x: S - 16, z: S - 16, radius: 4.2 },
  },
  laneWaypoints: {
    TOP: [
      { x: 16, z: 16 },
      { x: 14, z: 42 },
      { x: 14, z: 132 },
      { x: 108, z: 136 },
      { x: 134, z: 134 },
    ],
    MID: [
      { x: 16, z: 16 },
      { x: 46, z: 46 },
      { x: 75, z: 75 },
      { x: 104, z: 104 },
      { x: 134, z: 134 },
    ],
    BOT: [
      { x: 16, z: 16 },
      { x: 42, z: 14 },
      { x: 132, z: 14 },
      { x: 136, z: 108 },
      { x: 134, z: 134 },
    ],
  } as Record<'TOP' | 'MID' | 'BOT', Vec2[]>,
  turrets: [
    ...BLUE_TURRET_DEFS.map((t, i) => ({
      ...t,
      id: `BLUE_${t.lane}_${t.tier}_${i}`,
      team: 'BLUE' as TeamId,
      attackRange: 10.5,
    })),
    ...BLUE_TURRET_DEFS.map((t, i) => {
      const m = mirror(t);
      return {
        ...t,
        x: m.x,
        z: m.z,
        id: `RED_${t.lane}_${t.tier}_${i}`,
        team: 'RED' as TeamId,
        attackRange: 10.5,
      };
    }),
  ] as TurretSpec[],
  inhibitors: [
    ...BLUE_INHIB_DEFS.map((b) => ({ ...b, id: `BLUE_INHIB_${b.lane}`, team: 'BLUE' as TeamId })),
    ...BLUE_INHIB_DEFS.map((b) => {
      const m = mirror(b);
      return { ...b, x: m.x, z: m.z, id: `RED_INHIB_${b.lane}`, team: 'RED' as TeamId };
    }),
  ] as InhibitorSpec[],
  jungleCamps: [
    ...BLUE_CAMPS.map((c) => ({ ...c, id: `BLUE_${c.kind}`, team: 'BLUE' as TeamId })),
    ...BLUE_CAMPS.map((c) => {
      const m = mirror(c);
      return { ...c, x: m.x, z: m.z, id: `RED_${c.kind}`, team: 'RED' as TeamId };
    }),
    { id: 'NEUTRAL_BARON', kind: 'BARON', team: 'NEUTRAL', x: 50, z: 104, radius: 7 },
    { id: 'NEUTRAL_DRAGON', kind: 'DRAGON', team: 'NEUTRAL', x: 100, z: 46, radius: 7 },
  ] as JungleCampSpec[],
  bushes: [
    ...BLUE_BUSHES.map((b, i) => ({ ...b, id: `BUSH_B_${i}` })),
    ...BLUE_BUSHES.map((b, i) => {
      const m = mirror(b);
      return { x: m.x, z: m.z, radius: b.radius, id: `BUSH_R_${i}` };
    }),
  ] as BushSpec[],
  /** Major jungle rock pillars separating lanes & pits (shared by 3D renderer and server movement clamp). */
  jungleWalls: [
    { x: 28, z: 54, radius: 6.5 },
    { x: 54, z: 28, radius: 6.5 },
    { x: 28, z: 98, radius: 6.0 },
    { x: 98, z: 28, radius: 6.0 },
    { x: 55, z: 78, radius: 5.0 },
    { x: 78, z: 55, radius: 5.0 },
    { x: 122, z: 96, radius: 6.5 },
    { x: 96, z: 122, radius: 6.5 },
    { x: 122, z: 52, radius: 6.0 },
    { x: 52, z: 122, radius: 6.0 },
    { x: 95, z: 72, radius: 5.0 },
    { x: 72, z: 95, radius: 5.0 },
  ] as ObstacleCircle[],
};

export function isPointInRiver(x: number, z: number): boolean {
  // Diagonal band centered around x + z = 150, excluding corners near bases
  const distToDiag = Math.abs(x + z - S) / Math.SQRT2;
  const distAlong = Math.abs(x - z) / Math.SQRT2;
  return distToDiag < 7.5 && distAlong < 68;
}

function smoothstep(e0: number, e1: number, v: number): number {
  const t = Math.max(0, Math.min(1, (v - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
}

/**
 * Matches the 3-tier sculpted elevation of `rift_map_5v5.glb` so champions, minions,
 * turrets, jungle monsters, and VFX walk cleanly down into the River (-1.2m), across
 * Lanes/Jungle (0.0m), and up the Base Staircases (+1.5m) & Fountain Dais (+2.05m).
 */
export function getRiftElevation(gx: number, gz: number): number {
  const x = gx - S * 0.5;
  const y = gz - S * 0.5;

  // Base high plateau (+1.5m) with smooth ramp along the 3 staircases
  const sdfBlue = Math.max((x + y + 78) * Math.SQRT1_2, x + 35.5, y + 35.5);
  const sdfRed = Math.max((78 - (x + y)) * Math.SQRT1_2, 35.5 - x, 35.5 - y);
  const baseM = Math.max(1 - smoothstep(-1.8, 2.2, sdfBlue), 1 - smoothstep(-1.8, 2.2, sdfRed));

  // River bed carved smoothly down to -1.2m (with shallower Mid ford)
  const meander = Math.sin((x - y) * 0.055) * 2.1;
  const distDiag = Math.abs((x + y) * Math.SQRT1_2 + meander);
  const along = Math.abs((x - y) * Math.SQRT1_2);
  const width = 6.5 + 1.5 * Math.exp(-(((along - 36) / 14) ** 2));
  const endFade = 1 - smoothstep(54, 66, along);
  const midFord = 1 - 0.32 * Math.exp(-((along / 7.5) ** 2));
  const rivM = (1 - smoothstep(width * 0.42, width + 3.8, distDiag)) * endFade * midFord;

  // Baron & Dragon recessed pit floors
  const dBaron = Math.hypot(x + 25, y - 29);
  const dDragon = Math.hypot(x - 25, y + 29);
  const pitM = Math.max(1 - smoothstep(6.2, 9.4, dBaron), 1 - smoothstep(6.2, 9.4, dDragon));

  // Fountain stepped dais
  const dBlueF = Math.hypot(x + 68.5, y + 68.5);
  const dRedF = Math.hypot(x - 68.5, y - 68.5);
  const fountM = Math.max(1 - smoothstep(4.8, 6.6, dBlueF), 1 - smoothstep(4.8, 6.6, dRedF));

  let h = -1.22 * rivM - 0.24 * pitM * (1 - rivM);
  h = h * (1 - baseM) + 1.5 * baseM + 0.55 * fountM;
  return h;
}

export function findBushAt(x: number, z: number): BushSpec | null {
  for (const bush of MAP_DATA.bushes) {
    const dx = x - bush.x;
    const dz = z - bush.z;
    if (dx * dx + dz * dz <= bush.radius * bush.radius) {
      return bush;
    }
  }
  return null;
}

/** Clamp a moving unit inside map bounds and push it smoothly outside all cliffs, pit walls, and base curtain walls. */
export function resolveMapCollision(x: number, z: number, unitRadius = 0.85): Vec2 {
  return resolveNavCollision(x, z, unitRadius);
}

export function getSpawnForTeam(team: TeamId): Vec2 {
  return team === 'BLUE' ? { x: 11, z: 11 } : { x: S - 11, z: S - 11 };
}

export function getLaneWaypoints(lane: LaneId, team: TeamId): Vec2[] {
  const key = lane === 'TOP' ? 'TOP' : lane === 'MID' ? 'MID' : 'BOT';
  const pts = MAP_DATA.laneWaypoints[key];
  return team === 'BLUE' ? pts : [...pts].reverse();
}
