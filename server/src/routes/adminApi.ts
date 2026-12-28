import { Router, type Response } from 'express';
import {
  championConfigSchema,
  itemConfigSchema,
  skillConfigSchema,
} from '@moba/shared';
import { gameConfigService, prisma } from '../config/gameConfig.ts';
import type { AuthRequest } from './api.ts';

export const adminRouter = Router();

/** Checks if assigning `recipeIds` to `itemId` introduces a self-reference or cycle. */
export function hasRecipeCycle(
  itemId: string,
  nextRecipeIds: string[],
  recipeMap: Map<string, string[]>,
): boolean {
  const stack = [...nextRecipeIds];
  const visited = new Set<string>();
  while (stack.length > 0) {
    const cur = stack.pop()!;
    if (cur === itemId) return true;
    if (visited.has(cur)) continue;
    visited.add(cur);
    const deps = recipeMap.get(cur);
    if (deps) stack.push(...deps);
  }
  return false;
}

function serializeChampion(c: {
  id: string;
  slug: string;
  name: string;
  title: string;
  role: string;
  resourceType: string;
  isPublished: boolean;
  baseHp: number;
  hpPerLevel: number;
  baseResource: number;
  resourcePerLevel: number;
  baseAd: number;
  adPerLevel: number;
  baseArmor: number;
  armorPerLevel: number;
  baseMr: number;
  mrPerLevel: number;
  baseAttackSpeed: number;
  attackSpeedPerLevel: number;
  attackRange: number;
  moveSpeed: number;
  visualConfigJson: string;
  skills?: Array<Parameters<typeof serializeSkill>[0]>;
}) {
  return {
    id: c.id,
    slug: c.slug,
    name: c.name,
    title: c.title,
    role: c.role,
    resourceType: c.resourceType,
    isPublished: c.isPublished,
    baseHp: c.baseHp,
    hpPerLevel: c.hpPerLevel,
    baseResource: c.baseResource,
    resourcePerLevel: c.resourcePerLevel,
    baseAd: c.baseAd,
    adPerLevel: c.adPerLevel,
    baseArmor: c.baseArmor,
    armorPerLevel: c.armorPerLevel,
    baseMr: c.baseMr,
    mrPerLevel: c.mrPerLevel,
    baseAttackSpeed: c.baseAttackSpeed,
    attackSpeedPerLevel: c.attackSpeedPerLevel,
    attackRange: c.attackRange,
    moveSpeed: c.moveSpeed,
    visual: JSON.parse(c.visualConfigJson),
    skills: c.skills?.map(serializeSkill),
  };
}

function serializeSkill(s: {
  id: string;
  championId: string | null;
  slot: string;
  name: string;
  description: string;
  archetype: string;
  cooldownsJson: string;
  costsJson: string;
  range: number;
  radius: number;
  width: number;
  projectileSpeed: number;
  castTime: number;
  maxRank: number;
  effectsJson: string;
  vfxConfigJson: string;
}) {
  return {
    id: s.id,
    championId: s.championId,
    slot: s.slot,
    name: s.name,
    description: s.description,
    archetype: s.archetype,
    cooldowns: JSON.parse(s.cooldownsJson),
    costs: JSON.parse(s.costsJson),
    range: s.range,
    radius: s.radius,
    width: s.width,
    projectileSpeed: s.projectileSpeed,
    castTime: s.castTime,
    maxRank: s.maxRank,
    effects: JSON.parse(s.effectsJson),
    vfx: JSON.parse(s.vfxConfigJson),
  };
}

function serializeItem(it: {
  id: string;
  slug: string;
  name: string;
  description: string;
  tier: string;
  totalCost: number;
  isPublished: boolean;
  statsJson: string;
  recipeIdsJson: string;
  uniquePassiveName: string | null;
  passiveEffectsJson: string;
  activeEffectsJson: string;
  activeCooldown: number;
  iconKey: string;
  iconColor: string;
}) {
  return {
    id: it.id,
    slug: it.slug,
    name: it.name,
    description: it.description,
    tier: it.tier,
    totalCost: it.totalCost,
    isPublished: it.isPublished,
    stats: JSON.parse(it.statsJson),
    recipeIds: JSON.parse(it.recipeIdsJson),
    uniquePassiveName: it.uniquePassiveName,
    passiveEffects: JSON.parse(it.passiveEffectsJson),
    activeEffects: JSON.parse(it.activeEffectsJson),
    activeCooldown: it.activeCooldown,
    iconKey: it.iconKey,
    iconColor: it.iconColor,
  };
}

function handlePrismaError(err: unknown, res: Response, fallbackMsg: string) {
  const code = (err as { code?: string })?.code;
  if (code === 'P2002') {
    res.status(409).json({ error: 'Duplicate unique field (slug already exists)' });
    return;
  }
  if (code === 'P2025') {
    res.status(404).json({ error: 'Record not found' });
    return;
  }
  if (code === 'P2003') {
    res.status(409).json({ error: 'Cannot delete: record is referenced by existing match history' });
    return;
  }
  res.status(500).json({ error: fallbackMsg });
}

// ---- Overview (includes unpublished drafts + all skills + publish history) ----

adminRouter.get('/overview', async (_req, res) => {
  const [champions, skills, items, publishes] = await Promise.all([
    prisma.champion.findMany({ include: { skills: true }, orderBy: { name: 'asc' } }),
    prisma.skill.findMany({ orderBy: [{ championId: 'asc' }, { slot: 'asc' }, { name: 'asc' }] }),
    prisma.item.findMany({ orderBy: [{ tier: 'asc' }, { totalCost: 'asc' }, { name: 'asc' }] }),
    prisma.gameConfigMeta.findMany({
      include: { publishedBy: { select: { displayName: true, username: true } } },
      orderBy: { version: 'desc' },
      take: 10,
    }),
  ]);
  const snap = gameConfigService.getSnapshot();
  res.json({
    configVersion: snap.version,
    publishedAt: snap.publishedAt,
    champions: champions.map(serializeChampion),
    skills: skills.map(serializeSkill),
    items: items.map(serializeItem),
    publishes: publishes.map((p) => ({
      version: p.version,
      publishedAt: p.publishedAt.toISOString(),
      notes: p.notes,
      publishedBy: p.publishedBy?.displayName ?? 'System',
    })),
  });
});

// ---- Champions CRUD ----

adminRouter.post('/champions', async (req, res) => {
  const parsed = championConfigSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid champion config', details: parsed.error.flatten() });
    return;
  }
  const c = parsed.data;
  try {
    const created = await prisma.champion.create({
      data: {
        slug: c.slug,
        name: c.name,
        title: c.title,
        role: c.role,
        resourceType: c.resourceType,
        isPublished: c.isPublished,
        baseHp: c.baseHp,
        hpPerLevel: c.hpPerLevel,
        baseResource: c.baseResource,
        resourcePerLevel: c.resourcePerLevel,
        baseAd: c.baseAd,
        adPerLevel: c.adPerLevel,
        baseArmor: c.baseArmor,
        armorPerLevel: c.armorPerLevel,
        baseMr: c.baseMr,
        mrPerLevel: c.mrPerLevel,
        baseAttackSpeed: c.baseAttackSpeed,
        attackSpeedPerLevel: c.attackSpeedPerLevel,
        attackRange: c.attackRange,
        moveSpeed: c.moveSpeed,
        visualConfigJson: JSON.stringify(c.visual),
      },
      include: { skills: true },
    });
    res.status(201).json({ champion: serializeChampion(created) });
  } catch (err) {
    handlePrismaError(err, res, 'Failed to create champion');
  }
});

adminRouter.put('/champions/:id', async (req, res) => {
  const parsed = championConfigSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid champion config', details: parsed.error.flatten() });
    return;
  }
  const c = parsed.data;
  try {
    const updated = await prisma.champion.update({
      where: { id: String(req.params.id) },
      data: {
        slug: c.slug,
        name: c.name,
        title: c.title,
        role: c.role,
        resourceType: c.resourceType,
        isPublished: c.isPublished,
        baseHp: c.baseHp,
        hpPerLevel: c.hpPerLevel,
        baseResource: c.baseResource,
        resourcePerLevel: c.resourcePerLevel,
        baseAd: c.baseAd,
        adPerLevel: c.adPerLevel,
        baseArmor: c.baseArmor,
        armorPerLevel: c.armorPerLevel,
        baseMr: c.baseMr,
        mrPerLevel: c.mrPerLevel,
        baseAttackSpeed: c.baseAttackSpeed,
        attackSpeedPerLevel: c.attackSpeedPerLevel,
        attackRange: c.attackRange,
        moveSpeed: c.moveSpeed,
        visualConfigJson: JSON.stringify(c.visual),
      },
      include: { skills: true },
    });
    res.json({ champion: serializeChampion(updated) });
  } catch (err) {
    handlePrismaError(err, res, 'Failed to update champion');
  }
});

adminRouter.delete('/champions/:id', async (req, res) => {
  try {
    await prisma.champion.delete({ where: { id: String(req.params.id) } });
    res.json({ deleted: true });
  } catch (err) {
    handlePrismaError(err, res, 'Failed to delete champion');
  }
});

// ---- Skills CRUD ----

adminRouter.post('/skills', async (req, res) => {
  const parsed = skillConfigSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid skill config', details: parsed.error.flatten() });
    return;
  }
  const s = parsed.data;
  try {
    const created = await prisma.skill.create({
      data: {
        championId: s.championId ?? null,
        slot: s.slot,
        name: s.name,
        description: s.description,
        archetype: s.archetype,
        cooldownsJson: JSON.stringify(s.cooldowns),
        costsJson: JSON.stringify(s.costs),
        range: s.range,
        radius: s.radius,
        width: s.width,
        projectileSpeed: s.projectileSpeed,
        castTime: s.castTime,
        maxRank: s.maxRank,
        effectsJson: JSON.stringify(s.effects),
        vfxConfigJson: JSON.stringify(s.vfx),
      },
    });
    res.status(201).json({ skill: serializeSkill(created) });
  } catch (err) {
    handlePrismaError(err, res, 'Failed to create skill');
  }
});

adminRouter.put('/skills/:id', async (req, res) => {
  const parsed = skillConfigSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid skill config', details: parsed.error.flatten() });
    return;
  }
  const s = parsed.data;
  try {
    const updated = await prisma.skill.update({
      where: { id: String(req.params.id) },
      data: {
        championId: s.championId ?? null,
        slot: s.slot,
        name: s.name,
        description: s.description,
        archetype: s.archetype,
        cooldownsJson: JSON.stringify(s.cooldowns),
        costsJson: JSON.stringify(s.costs),
        range: s.range,
        radius: s.radius,
        width: s.width,
        projectileSpeed: s.projectileSpeed,
        castTime: s.castTime,
        maxRank: s.maxRank,
        effectsJson: JSON.stringify(s.effects),
        vfxConfigJson: JSON.stringify(s.vfx),
      },
    });
    res.json({ skill: serializeSkill(updated) });
  } catch (err) {
    handlePrismaError(err, res, 'Failed to update skill');
  }
});

adminRouter.delete('/skills/:id', async (req, res) => {
  try {
    await prisma.skill.delete({ where: { id: String(req.params.id) } });
    res.json({ deleted: true });
  } catch (err) {
    handlePrismaError(err, res, 'Failed to delete skill');
  }
});

// ---- Items CRUD ----

adminRouter.post('/items', async (req, res) => {
  const parsed = itemConfigSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid item config', details: parsed.error.flatten() });
    return;
  }
  const it = parsed.data;
  try {
    const created = await prisma.item.create({
      data: {
        slug: it.slug,
        name: it.name,
        description: it.description,
        tier: it.tier,
        totalCost: it.totalCost,
        isPublished: it.isPublished,
        statsJson: JSON.stringify(it.stats),
        recipeIdsJson: JSON.stringify(it.recipeIds),
        uniquePassiveName: it.uniquePassiveName ?? null,
        passiveEffectsJson: JSON.stringify(it.passiveEffects),
        activeEffectsJson: JSON.stringify(it.activeEffects),
        activeCooldown: it.activeCooldown,
        iconKey: it.iconKey,
        iconColor: it.iconColor,
      },
    });
    res.status(201).json({ item: serializeItem(created) });
  } catch (err) {
    handlePrismaError(err, res, 'Failed to create item');
  }
});

adminRouter.put('/items/:id', async (req, res) => {
  const parsed = itemConfigSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid item config', details: parsed.error.flatten() });
    return;
  }
  const id = String(req.params.id);
  const it = parsed.data;
  const allItems = await prisma.item.findMany({ select: { id: true, recipeIdsJson: true } });
  const recipeMap = new Map<string, string[]>(
    allItems.map((row) => [row.id, JSON.parse(row.recipeIdsJson) as string[]]),
  );
  if (hasRecipeCycle(id, it.recipeIds, recipeMap)) {
    res.status(400).json({ error: 'Recipe creates a circular dependency' });
    return;
  }
  try {
    const updated = await prisma.item.update({
      where: { id },
      data: {
        slug: it.slug,
        name: it.name,
        description: it.description,
        tier: it.tier,
        totalCost: it.totalCost,
        isPublished: it.isPublished,
        statsJson: JSON.stringify(it.stats),
        recipeIdsJson: JSON.stringify(it.recipeIds),
        uniquePassiveName: it.uniquePassiveName ?? null,
        passiveEffectsJson: JSON.stringify(it.passiveEffects),
        activeEffectsJson: JSON.stringify(it.activeEffects),
        activeCooldown: it.activeCooldown,
        iconKey: it.iconKey,
        iconColor: it.iconColor,
      },
    });
    res.json({ item: serializeItem(updated) });
  } catch (err) {
    handlePrismaError(err, res, 'Failed to update item');
  }
});

adminRouter.delete('/items/:id', async (req, res) => {
  const id = String(req.params.id);
  try {
    await prisma.item.delete({ where: { id } });
    // Strip deleted component ID from any parent recipes so crafting trees stay clean
    const allItems = await prisma.item.findMany({ select: { id: true, recipeIdsJson: true } });
    for (const row of allItems) {
      const ids = JSON.parse(row.recipeIdsJson) as string[];
      if (ids.includes(id)) {
        await prisma.item.update({
          where: { id: row.id },
          data: { recipeIdsJson: JSON.stringify(ids.filter((x) => x !== id)) },
        });
      }
    }
    res.json({ deleted: true });
  } catch (err) {
    handlePrismaError(err, res, 'Failed to delete item');
  }
});

// ---- Hot-Reload Balance Publish ----

adminRouter.post('/publish', async (req: AuthRequest, res) => {
  const notes = typeof req.body?.notes === 'string' && req.body.notes.trim()
    ? req.body.notes.trim().slice(0, 200)
    : 'Admin balance publish';
  const snapshot = await gameConfigService.bumpAndReload(req.user?.id, notes);
  res.json({
    ok: true,
    version: snapshot.version,
    publishedAt: snapshot.publishedAt,
    champions: snapshot.champions.length,
    items: snapshot.items.length,
  });
});
