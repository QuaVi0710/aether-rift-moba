import { PrismaClient } from '@prisma/client';
import {
  championConfigSchema,
  itemConfigSchema,
  skillConfigSchema,
  type GameConfigSnapshot,
} from '@moba/shared';

export const prisma = new PrismaClient();

class GameConfigService {
  private snapshot: GameConfigSnapshot = {
    version: 0,
    publishedAt: new Date().toISOString(),
    champions: [],
    items: [],
  };

  getSnapshot(): GameConfigSnapshot {
    return this.snapshot;
  }

  async reload(): Promise<GameConfigSnapshot> {
    const [latestMeta, dbChamps, dbItems] = await Promise.all([
      prisma.gameConfigMeta.findFirst({ orderBy: { version: 'desc' } }),
      prisma.champion.findMany({
        where: { isPublished: true },
        include: { skills: true },
        orderBy: { name: 'asc' },
      }),
      prisma.item.findMany({
        where: { isPublished: true },
        orderBy: [{ tier: 'asc' }, { totalCost: 'asc' }],
      }),
    ]);

    const champions = dbChamps.map((c) => {
      const parsedChamp = championConfigSchema.parse({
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
      });

      const skills = c.skills.map((s) => ({
        ...skillConfigSchema.parse({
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
        }),
        id: s.id,
      }));

      return { ...parsedChamp, id: c.id, skills };
    });

    const items = dbItems.map((it) => ({
      ...itemConfigSchema.parse({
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
      }),
      id: it.id,
    }));

    this.snapshot = {
      version: latestMeta?.version ?? 1,
      publishedAt: (latestMeta?.publishedAt ?? new Date()).toISOString(),
      champions,
      items,
    };

    console.log(
      `[config] Loaded GameConfig v${this.snapshot.version}: ${champions.length} champions, ${items.length} items`,
    );
    return this.snapshot;
  }

  async bumpAndReload(publishedById?: string, notes?: string): Promise<GameConfigSnapshot> {
    const latest = await prisma.gameConfigMeta.findFirst({ orderBy: { version: 'desc' } });
    const nextVersion = (latest?.version ?? 0) + 1;
    await prisma.gameConfigMeta.create({
      data: { version: nextVersion, publishedById: publishedById ?? null, notes: notes ?? 'Admin balance publish' },
    });
    return this.reload();
  }
}

export const gameConfigService = new GameConfigService();
