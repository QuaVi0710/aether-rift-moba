import { GAME_CONSTANTS } from './constants.ts';
import type { Vec2 } from './mapData.ts';

const S = GAME_CONSTANTS.MAP_SIZE; // 150
const HALF = S * 0.5; // 75

interface OrientedEllipse {
  x: number;
  z: number;
  rx: number;
  rz: number;
  cos: number;
  sin: number;
}

interface WallSegment {
  ax: number;
  az: number;
  bx: number;
  bz: number;
  halfWidth: number;
}

/**
 * Exact 1:1 obstacle geometry matching `rift_map_5v5.glb`:
 * - 12 sweeping multi-lobe jungle cliff ridges (Blue & Red sides)
 * - Baron Pit (-25, +29) & Dragon Pit (+25, -29) horseshoe cliff walls (open toward river)
 * - Blue & Red Base fortified curtain walls (cleanly open at all 3 staircases!)
 */
const CLIFF_ELLIPSES: OrientedEllipse[] = [];
const BASE_WALL_SEGMENTS: WallSegment[] = [];

function pushCenteredEllipse(bx: number, bz: number, rx: number, rz: number, rot: number) {
  CLIFF_ELLIPSES.push({
    x: bx + HALF,
    z: bz + HALF,
    rx,
    rz,
    cos: Math.cos(-rot),
    sin: Math.sin(-rot),
  });
}

// 1. Sweeping multi-lobe jungle cliff ridges (mirror-symmetric, matching Blender Pass 3)
const BLUE_RIDGE_DEFS: Array<[number, number, number, number, number]> = [
  // Top/Wolves divider
  [-48, -22, 5.4, 3.8, 1.25], [-49, -12, 4.1, 3.0, 1.5], [-45, -28, 4.4, 3.0, 0.8],
  // Bot/Red divider
  [-22, -48, 5.4, 3.8, -0.25], [-12, -49, 4.1, 3.0, 0.0], [-28, -45, 4.4, 3.0, 0.7],
  // Blue Buff C-alcove
  [-47, 22, 5.2, 3.6, 0.45], [-40, 15, 3.9, 2.7, 0.85], [-31, 11, 3.5, 2.3, 0.2],
  // Red Buff C-alcove
  [22, -47, 5.2, 3.6, -1.05], [15, -40, 3.9, 2.7, -0.65], [11, -31, 3.5, 2.3, -1.3],
  // Mid-Left Banana Wall
  [-21, 2, 4.6, 2.9, 0.82], [-27, -5, 3.7, 2.5, 0.95], [-16, 7, 3.0, 2.1, 0.65],
  // Mid-Right Raptor L-Wall
  [2, -21, 4.6, 2.9, -0.78], [-5, -27, 3.7, 2.5, -0.65], [7, -16, 3.0, 2.1, -0.95],
];

for (const [bx, bz, rx, rz, rot] of BLUE_RIDGE_DEFS) {
  pushCenteredEllipse(bx, bz, rx, rz, rot);
  pushCenteredEllipse(-bx, -bz, rx, rz, rot + Math.PI);
}

// 2. Baron Pit (-25, +29) & Dragon Pit (+25, -29) horseshoe cliff walls (leaves river mouths wide open!)
for (let k = 0; k < 8; k++) {
  const angB = ((32 + k * 29.5) * Math.PI) / 180;
  pushCenteredEllipse(-25 + Math.cos(angB) * 9.8, 29 + Math.sin(angB) * 9.8, 3.5, 2.5, angB + Math.PI / 2);

  const angD = ((-148 + k * 29.5) * Math.PI) / 180;
  pushCenteredEllipse(25 + Math.cos(angD) * 9.8, -29 + Math.sin(angD) * 9.8, 3.5, 2.5, angD + Math.PI / 2);
}

// 3. Blue & Red Base Curtain Walls (leaves all 3 gates open for wide staircase passage!)
for (const sgn of [-1, 1]) {
  const segs: Array<[number, number, number, number]> = [
    [sgn * 74.5, sgn * 35.6, sgn * 67.6, sgn * 35.6],
    [sgn * 54.4, sgn * 35.6, sgn * 42.6, sgn * 35.6],
    [sgn * 35.6, sgn * 42.6, sgn * 35.6, sgn * 54.4],
    [sgn * 35.6, sgn * 67.6, sgn * 35.6, sgn * 74.5],
  ];
  for (const [ax, az, bx, bz] of segs) {
    BASE_WALL_SEGMENTS.push({
      ax: ax + HALF,
      az: az + HALF,
      bx: bx + HALF,
      bz: bz + HALF,
      halfWidth: 1.5,
    });
  }
}

function pointToSegmentClosest(px: number, pz: number, ax: number, az: number, bx: number, bz: number): Vec2 {
  const vx = bx - ax;
  const vz = bz - az;
  const l2 = vx * vx + vz * vz;
  const t = l2 > 1e-6 ? Math.max(0, Math.min(1, ((px - ax) * vx + (pz - az) * vz) / l2)) : 0;
  return { x: ax + t * vx, z: az + t * vz };
}

/** Checks if a circle at (x, z) overlaps any cliff, pit wall, base curtain wall, or outer border. */
export function isPointBlocked(x: number, z: number, unitRadius = 0.85): boolean {
  const margin = 4.2 + unitRadius;
  if (x < margin || x > S - margin || z < margin || z > S - margin) return true;

  for (const e of CLIFF_ELLIPSES) {
    const dx = x - e.x;
    const dz = z - e.z;
    const lx = dx * e.cos - dz * e.sin;
    const lz = dx * e.sin + dz * e.cos;
    const rx = e.rx + unitRadius;
    const rz = e.rz + unitRadius;
    if ((lx * lx) / (rx * rx) + (lz * lz) / (rz * rz) < 1) return true;
  }

  for (const w of BASE_WALL_SEGMENTS) {
    const c = pointToSegmentClosest(x, z, w.ax, w.az, w.bx, w.bz);
    const minDist = w.halfWidth + unitRadius;
    const dx = x - c.x;
    const dz = z - c.z;
    if (dx * dx + dz * dz < minDist * minDist) return true;
  }

  return false;
}

/** Pushes a point smoothly outside all cliffs, pit walls, base walls, and outer borders (never gets stuck). */
export function resolveNavCollision(x: number, z: number, unitRadius = 0.85): Vec2 {
  const margin = 4.2 + unitRadius;
  let rx = Math.max(margin, Math.min(S - margin, x));
  let rz = Math.max(margin, Math.min(S - margin, z));

  // Iterative projection (3 passes cleanly resolves intersecting cliff lobes & wall corners)
  for (let pass = 0; pass < 3; pass++) {
    let pushed = false;

    for (const e of CLIFF_ELLIPSES) {
      const dx = rx - e.x;
      const dz = rz - e.z;
      const lx = dx * e.cos - dz * e.sin;
      const lz = dx * e.sin + dz * e.cos;
      const erx = e.rx + unitRadius;
      const erz = e.rz + unitRadius;
      const normSq = (lx * lx) / (erx * erx) + (lz * lz) / (erz * erz);
      if (normSq < 1) {
        const norm = Math.sqrt(normSq) || 0.001;
        const outLx = (lx / norm) * 1.01;
        const outLz = (lz / norm) * 1.01;
        // Rotate back to world space
        rx = e.x + outLx * e.cos + outLz * e.sin;
        rz = e.z - outLx * e.sin + outLz * e.cos;
        pushed = true;
      }
    }

    for (const w of BASE_WALL_SEGMENTS) {
      const c = pointToSegmentClosest(rx, rz, w.ax, w.az, w.bx, w.bz);
      const dx = rx - c.x;
      const dz = rz - c.z;
      const minDist = w.halfWidth + unitRadius;
      const dSq = dx * dx + dz * dz;
      if (dSq < minDist * minDist) {
        const d = Math.sqrt(dSq);
        if (d > 1e-4) {
          rx = c.x + (dx / d) * (minDist + 0.02);
          rz = c.z + (dz / d) * (minDist + 0.02);
        } else {
          // Exactly on wall centerline: push along perpendicular normal
          const wx = w.bx - w.ax;
          const wz = w.bz - w.az;
          const wl = Math.hypot(wx, wz) || 1;
          rx = c.x + (-wz / wl) * (minDist + 0.05);
          rz = c.z + (wx / wl) * (minDist + 0.05);
        }
        pushed = true;
      }
    }

    rx = Math.max(margin, Math.min(S - margin, rx));
    rz = Math.max(margin, Math.min(S - margin, rz));
    if (!pushed) break;
  }

  return { x: rx, z: rz };
}

/**
 * Sliding movement resolution for PC movement, Mobile Joystick, and DASH skills:
 * prevents wall-clipping and slides smoothly along cliff faces without getting stuck.
 */
export function slideMove(fromX: number, fromZ: number, toX: number, toZ: number, unitRadius = 0.85): Vec2 {
  const dx = toX - fromX;
  const dz = toZ - fromZ;
  const totalDist = Math.hypot(dx, dz);
  if (totalDist < 1e-4) return resolveNavCollision(fromX, fromZ, unitRadius);

  // Sub-step long movements (e.g. fast Dash) so units can NEVER tunnel through thin base walls!
  const steps = Math.max(1, Math.ceil(totalDist / 0.75));
  let cx = fromX;
  let cz = fromZ;
  const stepX = dx / steps;
  const stepZ = dz / steps;

  for (let i = 0; i < steps; i++) {
    const nx = cx + stepX;
    const nz = cz + stepZ;
    if (!isPointBlocked(nx, nz, unitRadius)) {
      cx = nx;
      cz = nz;
      continue;
    }
    // Slide cleanly along wall tangent using iterative push-out, capped so we never jump across a wall
    const resolved = resolveNavCollision(nx, nz, unitRadius);
    if (Math.hypot(resolved.x - cx, resolved.z - cz) <= Math.hypot(stepX, stepZ) * 1.45 && !isPointBlocked(resolved.x, resolved.z, unitRadius)) {
      cx = resolved.x;
      cz = resolved.z;
    } else if (!isPointBlocked(nx, cz, unitRadius)) {
      cx = nx;
    } else if (!isPointBlocked(cx, nz, unitRadius)) {
      cz = nz;
    } else {
      break;
    }
  }
  return { x: cx, z: cz };
}

/**
 * Finds the nearest valid walkable point for BLINK / FLASH abilities (allows crossing walls!).
 */
export function findSafeBlinkPoint(targetX: number, targetZ: number, unitRadius = 0.85): Vec2 {
  const margin = 4.2 + unitRadius;
  const tx = Math.max(margin, Math.min(S - margin, targetX));
  const tz = Math.max(margin, Math.min(S - margin, targetZ));
  if (!isPointBlocked(tx, tz, unitRadius)) return { x: tx, z: tz };

  // Spiral search outward up to 12m for the closest valid landing spot
  for (let r = 0.8; r <= 12; r += 0.8) {
    const samples = Math.max(8, Math.round(r * 6));
    for (let i = 0; i < samples; i++) {
      const ang = (i / samples) * Math.PI * 2;
      const cx = tx + Math.cos(ang) * r;
      const cz = tz + Math.sin(ang) * r;
      if (!isPointBlocked(cx, cz, unitRadius)) return { x: cx, z: cz };
    }
  }
  return resolveNavCollision(tx, tz, unitRadius);
}

// ---- Precomputed 150x150 Navigation Grid for Fast A* Pathfinding ----
const GRID_W = 150;
const NAV_GRID = new Uint8Array(GRID_W * GRID_W);
for (let gz = 0; gz < GRID_W; gz++) {
  for (let gx = 0; gx < GRID_W; gx++) {
    NAV_GRID[gz * GRID_W + gx] = isPointBlocked(gx + 0.5, gz + 0.5, 0.9) ? 1 : 0;
  }
}

function nearestWalkableCell(gx: number, gz: number): [number, number] {
  const cx = Math.max(4, Math.min(GRID_W - 5, Math.floor(gx)));
  const cz = Math.max(4, Math.min(GRID_W - 5, Math.floor(gz)));
  if (NAV_GRID[cz * GRID_W + cx] === 0) return [cx, cz];
  for (let r = 1; r <= 14; r++) {
    for (let dz = -r; dz <= r; dz++) {
      for (let dx = -r; dx <= r; dx++) {
        if (Math.abs(dx) !== r && Math.abs(dz) !== r) continue;
        const nx = cx + dx;
        const nz = cz + dz;
        if (nx >= 4 && nx < GRID_W - 4 && nz >= 4 && nz < GRID_W - 4 && NAV_GRID[nz * GRID_W + nx] === 0) {
          return [nx, nz];
        }
      }
    }
  }
  return [cx, cz];
}

function hasLineOfSight(ax: number, az: number, bx: number, bz: number, unitRadius = 0.88): boolean {
  const dist = Math.hypot(bx - ax, bz - az);
  const steps = Math.max(2, Math.ceil(dist / 0.8));
  for (let i = 1; i < steps; i++) {
    const t = i / steps;
    if (isPointBlocked(ax + (bx - ax) * t, az + (bz - az) * t, unitRadius)) return false;
  }
  return true;
}

const DIRS: Array<[number, number, number]> = [
  [1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1],
  [1, 1, 1.414], [1, -1, 1.414], [-1, 1, 1.414], [-1, -1, 1.414],
];

/**
 * Fast 8-direction A* Pathfinding + Line-of-Sight string-pulling smoothing.
 * Used identically on Server (MatchRoom + Bot AI) and Client so units smoothly walk around
 * mountains, jungle cliffs, pit walls, and through Base staircases!
 */
export function findPath(startX: number, startZ: number, goalX: number, goalZ: number, unitRadius = 0.85): Vec2[] {
  const safeGoal = findSafeBlinkPoint(goalX, goalZ, unitRadius);
  if (hasLineOfSight(startX, startZ, safeGoal.x, safeGoal.z, unitRadius)) {
    return [safeGoal];
  }

  const [sx, sz] = nearestWalkableCell(startX, startZ);
  const [tx, tz] = nearestWalkableCell(safeGoal.x, safeGoal.z);
  const startIdx = sz * GRID_W + sx;
  const goalIdx = tz * GRID_W + tx;
  if (startIdx === goalIdx) return [safeGoal];

  const total = GRID_W * GRID_W;
  const gScore = new Float32Array(total).fill(1e9);
  const cameFrom = new Int32Array(total).fill(-1);
  const closed = new Uint8Array(total);

  // Compact binary min-heap for <1ms A* runtime
  const heapIdx: number[] = [startIdx];
  const heapF: number[] = [Math.hypot(tx - sx, tz - sz)];
  gScore[startIdx] = 0;

  const pushHeap = (node: number, f: number) => {
    heapIdx.push(node);
    heapF.push(f);
    let i = heapIdx.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (heapF[p] <= heapF[i]) break;
      [heapIdx[p], heapIdx[i]] = [heapIdx[i], heapIdx[p]];
      [heapF[p], heapF[i]] = [heapF[i], heapF[p]];
      i = p;
    }
  };

  const popHeap = (): number => {
    const top = heapIdx[0];
    const lastN = heapIdx.pop()!;
    const lastF = heapF.pop()!;
    if (heapIdx.length > 0) {
      heapIdx[0] = lastN;
      heapF[0] = lastF;
      let i = 0;
      const len = heapIdx.length;
      while (true) {
        const l = (i << 1) + 1;
        const r = l + 1;
        let sm = i;
        if (l < len && heapF[l] < heapF[sm]) sm = l;
        if (r < len && heapF[r] < heapF[sm]) sm = r;
        if (sm === i) break;
        [heapIdx[i], heapIdx[sm]] = [heapIdx[sm], heapIdx[i]];
        [heapF[i], heapF[sm]] = [heapF[sm], heapF[i]];
        i = sm;
      }
    }
    return top;
  };

  let expanded = 0;
  let bestNode = startIdx;
  let bestH = Math.hypot(tx - sx, tz - sz);

  while (heapIdx.length > 0 && expanded < 3600) {
    const cur = popHeap();
    if (closed[cur]) continue;
    closed[cur] = 1;
    expanded++;

    if (cur === goalIdx) {
      bestNode = cur;
      break;
    }

    const cx = cur % GRID_W;
    const cz = (cur - cx) / GRID_W;
    const h = Math.hypot(tx - cx, tz - cz);
    if (h < bestH) {
      bestH = h;
      bestNode = cur;
    }

    const curG = gScore[cur];
    for (const [dx, dz, cost] of DIRS) {
      const nx = cx + dx;
      const nz = cz + dz;
      if (nx < 4 || nx >= GRID_W - 4 || nz < 4 || nz >= GRID_W - 4) continue;
      const nIdx = nz * GRID_W + nx;
      if (closed[nIdx] || NAV_GRID[nIdx] === 1) continue;
      // Prevent corner-cutting through diagonal wall vertices
      if (dx !== 0 && dz !== 0) {
        if (NAV_GRID[cz * GRID_W + nx] === 1 || NAV_GRID[nz * GRID_W + cx] === 1) continue;
      }
      const ng = curG + cost;
      if (ng < gScore[nIdx]) {
        gScore[nIdx] = ng;
        cameFrom[nIdx] = cur;
        pushHeap(nIdx, ng + Math.hypot(tx - nx, tz - nz) * 1.05);
      }
    }
  }

  // Reconstruct raw grid path
  const raw: Vec2[] = [];
  let trace = bestNode;
  while (trace !== -1 && trace !== startIdx) {
    const gx = trace % GRID_W;
    const gz = (trace - gx) / GRID_W;
    raw.push({ x: gx + 0.5, z: gz + 0.5 });
    trace = cameFrom[trace];
  }
  raw.reverse();
  if (raw.length === 0) return [safeGoal];
  raw[raw.length - 1] = safeGoal;

  // String-pulling Line-of-Sight path smoothing (eliminates staircase wobble!)
  const smoothed: Vec2[] = [];
  let anchor: Vec2 = { x: startX, z: startZ };
  let idx = 0;
  while (idx < raw.length) {
    let farthest = idx;
    for (let j = raw.length - 1; j > idx; j--) {
      if (hasLineOfSight(anchor.x, anchor.z, raw[j].x, raw[j].z, unitRadius)) {
        farthest = j;
        break;
      }
    }
    smoothed.push(raw[farthest]);
    anchor = raw[farthest];
    idx = farthest + 1;
  }

  return smoothed;
}
