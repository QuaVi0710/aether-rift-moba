import test from 'node:test';
import assert from 'node:assert/strict';
import {
  MAP_DATA,
  computeCcDuration,
  computeCombineCost,
  computeCooldown,
  computeEffectiveDefense,
  computeMitigatedDamage,
  computeRawDamage,
  defenseDamageMultiplier,
  findBushAt,
  findPath,
  findSafeBlinkPoint,
  getRiftElevation,
  isPointBlocked,
  isPointInRiver,
  resolveMapCollision,
  slideMove,
  skillConfigSchema,
  statAtLevel,
} from './index.ts';

test('LoL armor/MR mitigation follows 100 / (100 + Def)', () => {
  assert.equal(defenseDamageMultiplier(0), 1);
  assert.equal(defenseDamageMultiplier(100), 0.5);
  assert.equal(defenseDamageMultiplier(300), 0.25);
  assert.equal(defenseDamageMultiplier(-100), 1.5);
});

test('penetration applies in exact LoL order and never drops below 0', () => {
  // 100 armor -> -10 flat red (90) -> -20% red (72) -> -30% pen (50.4) -> -18 flat pen (32.4)
  const eff = computeEffectiveDefense(100, {
    flatReduction: 10,
    percentReduction: 0.2,
    percentPen: 0.3,
    flatPen: 18,
  });
  assert.ok(Math.abs(eff - 32.4) < 1e-9);

  // Penetration cannot make positive defense negative
  assert.equal(computeEffectiveDefense(10, { flatPen: 25 }), 0);
});

test('mitigated damage respects physical, magic, and true damage types', () => {
  assert.equal(computeMitigatedDamage(200, 'PHYSICAL', 100, 50), 100);
  assert.equal(computeMitigatedDamage(200, 'MAGIC', 100, 100), 100);
  assert.equal(computeMitigatedDamage(200, 'TRUE', 500, 500), 200);
});

test('raw damage scaling combines base, AD, AP, MaxHP, and MissingHP', () => {
  const raw = computeRawDamage({
    baseDamage: 100,
    scaling: { adRatio: 0.8, apRatio: 0.5, targetMaxHpRatio: 0.1, targetMissingHpRatio: 0.2 },
    casterAd: 100,
    casterAp: 200,
    casterMaxHp: 2000,
    targetMaxHp: 1000,
    targetCurrentHp: 600,
  });
  // 100 + 80 + 100 + 100 + 80 = 460
  assert.equal(raw, 460);
});

test('ability haste, tenacity, level scaling, and item combine cost', () => {
  assert.equal(computeCooldown(10, 100), 5);
  assert.equal(computeCcDuration(2.0, 'STUN', 0.5), 1.0);
  assert.equal(computeCcDuration(1.0, 'STUN', 0.9), 0.3);
  assert.equal(computeCcDuration(1.0, 'KNOCKUP', 0.5), 1.0);
  assert.equal(statAtLevel(600, 100, 1), 600);
  assert.equal(statAtLevel(600, 100, 18), 2300);
  assert.equal(computeCombineCost(3000, [1300, 875]), 825);
});

test('skillConfigSchema validates a data-driven skill JSON payload', () => {
  const parsed = skillConfigSchema.parse({
    slot: 'Q',
    name: 'Solar Lance',
    description: 'Fires a piercing bolt of light.',
    archetype: 'SKILLSHOT_LINEAR',
    cooldowns: [9, 8, 7, 6, 5],
    costs: [50, 55, 60, 65, 70],
    range: 11,
    width: 1.2,
    projectileSpeed: 18,
    effects: [
      {
        type: 'DAMAGE',
        damageType: 'MAGIC',
        baseByRank: [70, 115, 160, 205, 250],
        scaling: { apRatio: 0.75 },
      },
      {
        type: 'CROWD_CONTROL',
        ccType: 'SLOW',
        durationByRank: [1.5, 1.5, 1.5, 1.5, 1.5],
        magnitude: 0.35,
      },
    ],
    vfx: {
      primaryColor: '#f59e0b',
      shape: 'BOLT',
      radius: 1.2,
      particlePreset: 'ARCANE',
      sfxKey: 'solar_lance',
    },
  });
  assert.equal(parsed.archetype, 'SKILLSHOT_LINEAR');
  assert.equal(parsed.effects.length, 2);
});

test('MAP_DATA has symmetric 5v5 structures, river, bushes, and wall collision push-out', () => {
  const blueTurrets = MAP_DATA.turrets.filter((t) => t.team === 'BLUE');
  const redTurrets = MAP_DATA.turrets.filter((t) => t.team === 'RED');
  assert.equal(blueTurrets.length, 11);
  assert.equal(redTurrets.length, 11);
  assert.equal(MAP_DATA.inhibitors.length, 6);
  assert.equal(isPointInRiver(75, 75), true);
  assert.equal(isPointInRiver(15, 15), false);

  const sampleBush = MAP_DATA.bushes[0];
  assert.equal(findBushAt(sampleBush.x, sampleBush.z)?.id, sampleBush.id);

  const wall = MAP_DATA.jungleWalls[0];
  const resolved = resolveMapCollision(wall.x + 1, wall.z, 0.85);
  assert.equal(isPointBlocked(resolved.x, resolved.z, 0.8), false);

  // Base curtain wall blocks direct traversal, while A* routes cleanly around/through stairs!
  assert.equal(isPointBlocked(28, 39.4, 0.85), true); // Blue base north wall between Top & Mid gates
  const slid = slideMove(28, 33, 28, 45, 0.85);
  assert.equal(isPointBlocked(slid.x, slid.z, 0.8), false);
  assert.ok(slid.z < 39.4, 'slideMove must not tunnel through base curtain wall');

  const path = findPath(26, 26, 26, 52, 0.85);
  assert.ok(path.length >= 2, 'A* must route around base curtain wall through gate');
  for (const pt of path) {
    assert.equal(isPointBlocked(pt.x, pt.z, 0.8), false);
  }

  // Blink crosses base wall cleanly to valid walkable spot
  const blinked = findSafeBlinkPoint(28, 44, 0.85);
  assert.equal(isPointBlocked(blinked.x, blinked.z, 0.8), false);
  assert.ok(blinked.z > 40);

  // 3-tier Summoner's Rift elevation: Fountain > Base (+1.5) > Lane (0) > River (-1.2)
  const yFountain = getRiftElevation(6.5, 6.5);
  const yBase = getRiftElevation(20, 20);
  const yLane = getRiftElevation(14, 75);
  const yRiver = getRiftElevation(56, 94);
  assert.ok(yFountain > yBase + 0.3 && yBase > 1.3 && Math.abs(yLane) < 0.15 && yRiver < -0.9);
});
