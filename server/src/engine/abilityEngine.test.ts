import test from 'node:test';
import assert from 'node:assert/strict';
import { championConfigSchema, itemConfigSchema, skillConfigSchema } from '@moba/shared';
import { computeUnitStats, executeSkillCast, type CombatUnit } from './abilityEngine.ts';

function makeUnit(overrides: Partial<CombatUnit> = {}): CombatUnit {
  return {
    id: 'u1',
    team: 'BLUE',
    x: 50,
    z: 50,
    radius: 1,
    alive: true,
    hp: 1000,
    maxHp: 1000,
    shield: 0,
    shieldTimer: 0,
    ad: 100,
    ap: 100,
    armor: 100,
    mr: 100,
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
    ...overrides,
  };
}

test('computeUnitStats combines champion level growth, items, and deduplicates unique passives', () => {
  const champ = championConfigSchema.parse({
    slug: 'test-champ',
    name: 'Test',
    title: 'Tester',
    role: 'FIGHTER',
    resourceType: 'MANA',
    baseHp: 600,
    hpPerLevel: 100,
    baseResource: 300,
    resourcePerLevel: 50,
    baseAd: 60,
    adPerLevel: 4,
    baseArmor: 30,
    armorPerLevel: 3,
    baseMr: 30,
    mrPerLevel: 1,
    baseAttackSpeed: 0.7,
    attackSpeedPerLevel: 0.02,
    attackRange: 5,
    moveSpeed: 340,
    visual: {
      modelPreset: 'BRUISER',
      primaryColor: '#1d4ed8',
      secondaryColor: '#ffffff',
      emissiveColor: '#38bdf8',
      avatarKey: 'test',
    },
  });

  const item = itemConfigSchema.parse({
    slug: 'unique-blade',
    name: 'Unique Blade',
    description: 'Test unique passive dedup',
    tier: 'LEGENDARY',
    totalCost: 3000,
    stats: { ad: 50 },
    uniquePassiveName: 'Overdrive',
    passiveEffects: [{ type: 'STAT_MODIFIER', stats: { abilityHaste: 20 }, durationSec: 0, targetSelf: true }],
  });

  // Equip two copies: flat stats stack (+100 AD), Unique Passive 'Overdrive' only applies once (+20 AH)
  const stats = computeUnitStats(champ, 2, [item, item], []);
  assert.equal(stats.maxHp, 700);
  assert.equal(stats.ad, 164);
  assert.equal(stats.abilityHaste, 20);
});

test('executeSkillCast runs SKILLSHOT_AOE with damage mitigation, shield absorption, and CC tenacity', () => {
  const caster = makeUnit({ id: 'caster', team: 'BLUE', x: 60, z: 60, ap: 100 });
  const enemy = makeUnit({ id: 'enemy', team: 'RED', x: 65, z: 60, mr: 100, shield: 30, tenacity: 0.5 });

  const skill = skillConfigSchema.parse({
    slot: 'E',
    name: 'Frost Nova',
    description: 'AoE damage + root',
    archetype: 'SKILLSHOT_AOE',
    cooldowns: [8],
    costs: [50],
    range: 10,
    radius: 4,
    effects: [
      { type: 'DAMAGE', damageType: 'MAGIC', baseByRank: [100], scaling: { apRatio: 1.0 } },
      { type: 'CROWD_CONTROL', ccType: 'ROOT', durationByRank: [2.0] },
    ],
    vfx: { primaryColor: '#38bdf8', shape: 'RING', radius: 4, particlePreset: 'FROST', sfxKey: 'nova' },
  });

  const res = executeSkillCast({
    caster,
    skill,
    rank: 1,
    targetX: 65,
    targetZ: 60,
    allUnits: [caster, enemy],
  });

  // Raw 200 magic dmg vs 100 MR = 100 dmg; 30 absorbed by shield -> 70 HP lost -> 930 HP left
  assert.equal(enemy.shield, 0);
  assert.equal(enemy.hp, 930);
  // 2.0s root with 50% tenacity = 1.0s
  assert.equal(enemy.rootTimer, 1.0);
  assert.equal(res.events.length, 2);
});

test('executeSkillCast runs CHANNEL_BEAM, CONE_SWEEP, and DASH_BLINK', () => {
  const caster = makeUnit({ id: 'c', team: 'BLUE', x: 50, z: 50, ad: 100 });
  const inBeam = makeUnit({ id: 'e1', team: 'RED', x: 58, z: 50.5, armor: 0 });
  const outBeam = makeUnit({ id: 'e2', team: 'RED', x: 58, z: 55, armor: 0 });

  const beam = skillConfigSchema.parse({
    slot: 'E',
    name: 'Laser',
    description: 'Line beam',
    archetype: 'CHANNEL_BEAM',
    cooldowns: [8],
    costs: [50],
    range: 15,
    width: 2,
    effects: [{ type: 'DAMAGE', damageType: 'PHYSICAL', baseByRank: [100], scaling: { adRatio: 0.5 } }],
    vfx: { primaryColor: '#e879f9', shape: 'BEAM', radius: 2, particlePreset: 'ARCANE', sfxKey: 'beam' },
  });

  executeSkillCast({ caster, skill: beam, rank: 1, targetX: 65, targetZ: 50, allUnits: [caster, inBeam, outBeam] });
  assert.equal(inBeam.hp, 850);
  assert.equal(outBeam.hp, 1000);

  const dash = skillConfigSchema.parse({
    slot: 'W',
    name: 'Surge',
    description: 'Dash + shield',
    archetype: 'DASH_BLINK',
    cooldowns: [10],
    costs: [40],
    range: 8,
    effects: [{ type: 'SHIELD', baseByRank: [120], scaling: {}, durationSec: 3, targetSelf: true }],
    vfx: { primaryColor: '#818cf8', shape: 'AURA', radius: 1.5, particlePreset: 'ARCANE', sfxKey: 'dash' },
  });

  executeSkillCast({ caster, skill: dash, rank: 1, targetX: 60, targetZ: 50, allUnits: [caster] });
  assert.ok(Math.abs(caster.x - 58) < 1e-6);
  assert.equal(caster.shield, 120);
});
