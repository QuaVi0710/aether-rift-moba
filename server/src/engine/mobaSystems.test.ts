import test from 'node:test';
import assert from 'node:assert/strict';
import { MAP_DATA, itemConfigSchema } from '@moba/shared';
import { isVisibleToTeam, sellItemAtSlot, tryPurchaseItem } from './mobaSystems.ts';

test('Fog of War hides enemies out of vision radius and inside bushes unless warded', () => {
  const blueChamp = { team: 'BLUE' as const, x: 50, z: 50, radius: 13.5 };
  // Inside vision radius in open lane -> visible
  assert.equal(isVisibleToTeam({ team: 'RED', x: 58, z: 50 }, 'BLUE', [blueChamp]), true);
  // Outside vision radius -> hidden (anti-map-hack)
  assert.equal(isVisibleToTeam({ team: 'RED', x: 80, z: 80 }, 'BLUE', [blueChamp]), false);

  // Enemy hiding in a bush while Blue stands right outside the bush -> hidden!
  const bush = MAP_DATA.bushes[0];
  const outsideObserver = { team: 'BLUE' as const, x: bush.x + bush.radius + 1.5, z: bush.z, radius: 13.5 };
  assert.equal(isVisibleToTeam({ team: 'RED', x: bush.x, z: bush.z }, 'BLUE', [outsideObserver]), false);

  // Placing a Blue ward inside the SAME bush reveals the enemy!
  const wardInBush = { team: 'BLUE' as const, x: bush.x + 0.5, z: bush.z, radius: 9 };
  assert.equal(isVisibleToTeam({ team: 'RED', x: bush.x, z: bush.z }, 'BLUE', [outsideObserver, wardInBush]), true);

  // Enemy attacking from inside bush reveals briefly
  assert.equal(
    isVisibleToTeam({ team: 'RED', x: bush.x, z: bush.z, revealedTimer: 1.5 }, 'BLUE', [outsideObserver]),
    true,
  );
});

test('Shop crafting consumes nested Basic & Epic components and discounts totalCost', () => {
  const ruby = {
    ...itemConfigSchema.parse({ slug: 'ruby', name: 'Ruby', description: 'HP', tier: 'BASIC', totalCost: 400, stats: { hp: 150 } }),
    id: 'id_ruby',
  };
  const pick = {
    ...itemConfigSchema.parse({ slug: 'pick', name: 'Pick', description: 'AD', tier: 'BASIC', totalCost: 875, stats: { ad: 25 } }),
    id: 'id_pick',
  };
  const heart = {
    ...itemConfigSchema.parse({
      slug: 'heart',
      name: 'Heart',
      description: 'HP+AH',
      tier: 'EPIC',
      totalCost: 800,
      stats: { hp: 200 },
      recipeIds: ['id_ruby'],
    }),
    id: 'id_heart',
  };
  const cleaver = {
    ...itemConfigSchema.parse({
      slug: 'cleaver',
      name: 'Cleaver',
      description: 'Mythic',
      tier: 'MYTHIC',
      totalCost: 3100,
      stats: { ad: 55, hp: 400 },
      recipeIds: ['id_pick', 'id_heart'],
    }),
    id: 'id_cleaver',
  };

  const catalog = [ruby, pick, heart, cleaver];

  // Player owns Pick (875) + Ruby (400, nested inside Heart) and has 1900g.
  // Net cost = 3100 - 875 - 400 = 1825g -> succeeds, consumes both components, leaves 75g!
  const res = tryPurchaseItem(1900, ['id_pick', 'id_ruby'], 'id_cleaver', catalog);
  assert.equal(res.ok, true);
  assert.equal(res.costPaid, 1825);
  assert.equal(res.gold, 75);
  assert.deepEqual(res.ownedItemIds, ['id_cleaver']);

  // Selling refunds 70% of 3100 = 2170g
  const sold = sellItemAtSlot(res.gold, res.ownedItemIds, 0, catalog);
  assert.equal(sold.ok, true);
  assert.equal(sold.refund, 2170);
  assert.equal(sold.gold, 2245);
  assert.deepEqual(sold.ownedItemIds, []);
});
