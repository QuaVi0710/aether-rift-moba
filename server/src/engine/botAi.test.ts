import test from 'node:test';
import assert from 'node:assert/strict';
import { MAP_DATA, itemConfigSchema } from '@moba/shared';
import { decideBotAction, type BotDecisionContext } from './botAi.ts';

function baseCtx(overrides: Partial<BotDecisionContext> = {}): BotDecisionContext {
  return {
    botId: 'bot_1',
    team: 'BLUE',
    role: 'FIGHTER',
    difficulty: 'MEDIUM',
    assignedLane: 'MID',
    x: 64,
    z: 64,
    hp: 620,
    maxHp: 620,
    ad: 70,
    gold: 500,
    attackRange: 5,
    ownedItemIds: [],
    readySkills: [{ slot: 'Q', range: 13 }],
    enemyChamps: [],
    alliedMinions: [],
    enemyMinions: [],
    enemyTurrets: [],
    enemyStructures: [],
    aliveMonsters: [],
    itemCatalog: [],
    ...overrides,
  };
}

test('Bot retreats immediately from enemy turret when no allied minions are tanking', () => {
  const redMidOuter = MAP_DATA.turrets.find((t) => t.team === 'RED' && t.lane === 'MID' && t.tier === 'OUTER')!;
  const act = decideBotAction(
    baseCtx({
      x: redMidOuter.x - 5,
      z: redMidOuter.z - 5,
      enemyTurrets: [{ id: redMidOuter.id, team: 'RED', x: redMidOuter.x, z: redMidOuter.z, hp: 3500, maxHp: 3500, alive: true, attackRange: 10.5 }],
      alliedMinions: [],
    }),
  );
  assert.equal(act.type, 'RETREAT');
});

test('Bot prioritizes last-hitting low-HP enemy minion over full-HP minion', () => {
  const act = decideBotAction(
    baseCtx({
      x: 70,
      z: 70,
      ad: 70,
      enemyMinions: [
        { id: 'm_full', team: 'RED', x: 72, z: 70, hp: 450, maxHp: 450, alive: true },
        { id: 'm_low', team: 'RED', x: 73, z: 70, hp: 55, maxHp: 450, alive: true },
      ],
    }),
  );
  assert.deepEqual(act, { type: 'ATTACK', targetId: 'm_low' });
});

test('Bot recalls when low HP and safe, and auto-buys items at Fountain', () => {
  const recallAct = decideBotAction(baseCtx({ x: 50, z: 50, hp: 120, maxHp: 620 }));
  assert.equal(recallAct.type, 'RECALL');

  const blade = {
    ...itemConfigSchema.parse({ slug: 'iron-blade', name: 'Iron Blade', description: 'AD', tier: 'BASIC', totalCost: 350, stats: { ad: 10 } }),
    id: 'id_blade',
  };
  const buyAct = decideBotAction(baseCtx({ x: 9, z: 9, gold: 500, itemCatalog: [blade] }));
  assert.deepEqual(buyAct, { type: 'BUY_ITEM', itemId: 'id_blade' });
});
