import * as THREE from 'three';
import {
  championConfigSchema,
  skillConfigSchema,
  type ChampionConfig,
  type SkillConfig,
} from '@moba/shared';
import { createStylizedRimMaterial } from './shaders.ts';
import { loadOptionalGlb, prepareAnimatedGlbInstance, type GlbAnimator } from './modelLoader.ts';

/** Fallback Sample Champion used if the server is offline; overwritten by live /api/config when online. */
export const SAMPLE_CHAMPION: ChampionConfig = championConfigSchema.parse({
  slug: 'kaelen',
  name: 'Kaelen',
  title: 'The Aether Warden',
  role: 'FIGHTER',
  resourceType: 'MANA',
  isPublished: true,
  baseHp: 620,
  hpPerLevel: 98,
  baseResource: 340,
  resourcePerLevel: 45,
  baseAd: 66,
  adPerLevel: 3.8,
  baseArmor: 36,
  armorPerLevel: 4.2,
  baseMr: 32,
  mrPerLevel: 2.0,
  baseAttackSpeed: 0.72,
  attackSpeedPerLevel: 0.03,
  attackRange: 4.8,
  moveSpeed: 345,
  visual: {
    modelPreset: 'BRUISER',
    primaryColor: '#1d4ed8',
    secondaryColor: '#e2e8f0',
    emissiveColor: '#38bdf8',
    scale: 1.0,
    avatarKey: 'kaelen',
  },
});

export const SAMPLE_SKILLS: Record<'Q' | 'W' | 'E' | 'R', SkillConfig> = {
  Q: skillConfigSchema.parse({
    slot: 'Q',
    name: 'Aether Lance',
    description: 'Fires a piercing lance of condensed aether dealing magic damage.',
    archetype: 'SKILLSHOT_LINEAR',
    cooldowns: [7, 6.2, 5.4, 4.6, 3.8],
    costs: [45, 50, 55, 60, 65],
    range: 13.5,
    radius: 1.1,
    width: 1.4,
    projectileSpeed: 28,
    castTime: 0.12,
    maxRank: 5,
    effects: [
      {
        type: 'DAMAGE',
        damageType: 'MAGIC',
        baseByRank: [85, 130, 175, 220, 265],
        scaling: { apRatio: 0.75, adRatio: 0.45 },
      },
    ],
    vfx: {
      primaryColor: '#38bdf8',
      secondaryColor: '#e0f2fe',
      shape: 'BOLT',
      radius: 1.1,
      particlePreset: 'ARCANE',
      sfxKey: 'aether_lance',
    },
  }),
  W: skillConfigSchema.parse({
    slot: 'W',
    name: 'Astral Surge',
    description: 'Dashes swiftly in the target direction and grants a protective shield.',
    archetype: 'DASH_BLINK',
    cooldowns: [11, 10, 9, 8, 7],
    costs: [50, 50, 50, 50, 50],
    range: 8.5,
    radius: 0,
    width: 1.5,
    projectileSpeed: 0,
    castTime: 0.05,
    maxRank: 5,
    effects: [
      {
        type: 'SHIELD',
        baseByRank: [95, 135, 175, 215, 255],
        scaling: { apRatio: 0.5 },
        durationSec: 3.5,
        targetSelf: true,
      },
    ],
    vfx: {
      primaryColor: '#818cf8',
      secondaryColor: '#c7d2fe',
      shape: 'AURA',
      radius: 1.8,
      particlePreset: 'ARCANE',
      sfxKey: 'astral_surge',
    },
  }),
  E: skillConfigSchema.parse({
    slot: 'E',
    name: 'Shatter Ring',
    description: 'Detonates a runic shockwave at target area, dealing damage and slowing enemies.',
    archetype: 'SKILLSHOT_AOE',
    cooldowns: [10, 9.2, 8.4, 7.6, 6.8],
    costs: [60, 65, 70, 75, 80],
    range: 11.5,
    radius: 3.8,
    width: 0,
    projectileSpeed: 0,
    castTime: 0.15,
    maxRank: 5,
    effects: [
      {
        type: 'DAMAGE',
        damageType: 'PHYSICAL',
        baseByRank: [80, 120, 160, 200, 240],
        scaling: { adRatio: 0.85 },
      },
      {
        type: 'CROWD_CONTROL',
        ccType: 'SLOW',
        durationByRank: [1.5, 1.75, 2.0, 2.25, 2.5],
        magnitude: 0.35,
      },
    ],
    vfx: {
      primaryColor: '#f59e0b',
      secondaryColor: '#fef3c7',
      shape: 'RING',
      radius: 3.8,
      particlePreset: 'FLAME',
      sfxKey: 'shatter_ring',
    },
  }),
  R: skillConfigSchema.parse({
    slot: 'R',
    name: 'Solar Convergence',
    description: 'Summons a radiant storm zone that pulses heavy magic damage.',
    archetype: 'SUMMON_ZONE',
    cooldowns: [36, 28, 22],
    costs: [100, 100, 100],
    range: 14,
    radius: 5.2,
    width: 0,
    projectileSpeed: 0,
    castTime: 0.2,
    maxRank: 3,
    effects: [
      {
        type: 'DAMAGE',
        damageType: 'MAGIC',
        baseByRank: [110, 165, 220],
        scaling: { apRatio: 0.65 },
      },
    ],
    vfx: {
      primaryColor: '#fbbf24',
      secondaryColor: '#fef08a',
      shape: 'ZONE',
      radius: 5.2,
      particlePreset: 'FLAME',
      sfxKey: 'solar_convergence',
    },
  }),
};

export interface ChampionRig {
  root: THREE.Group;
  body: THREE.Group;
  leftLeg: THREE.Object3D;
  rightLeg: THREE.Object3D;
  leftArm: THREE.Object3D;
  weaponPivot: THREE.Group;
  cape: THREE.Object3D;
  shieldSphere: THREE.Mesh;
  hpBarBg?: THREE.Mesh;
  hpBarFill?: THREE.Mesh;
  animator?: GlbAnimator;
}

/**
 * Builds an articulated stylized MOBA champion rig with smooth organic capsules/lathe silhouettes,
 * role-specific weapons, and automatic upgrade to a Blender `.glb` if `/models/<slug>.glb` exists.
 */
export function buildStylizedChampionMesh(
  primaryHex: string,
  emissiveHex: string,
  teamHex: number,
  scale = 1,
  preset: ChampionConfig['visual']['modelPreset'] = 'BRUISER',
  slug?: string,
): ChampionRig {
  const root = new THREE.Group();
  root.scale.setScalar(scale);

  // Team selection ground ring
  const ring = new THREE.Mesh(
    new THREE.RingGeometry(0.92, 1.12, 32),
    new THREE.MeshBasicMaterial({ color: teamHex, transparent: true, opacity: 0.85, side: THREE.DoubleSide }),
  );
  ring.rotation.x = -Math.PI / 2;
  ring.position.y = 0.08;
  root.add(ring);

  const body = new THREE.Group();
  root.add(body);

  const armorMat = createStylizedRimMaterial({
    color: primaryHex,
    rimColor: emissiveHex,
    rimIntensity: 0.85,
    roughness: 0.45,
    metalness: 0.35,
  });
  const trimMat = createStylizedRimMaterial({
    color: '#e2e8f0',
    rimColor: emissiveHex,
    roughness: 0.32,
    metalness: 0.58,
  });
  const glowMat = new THREE.MeshStandardMaterial({
    color: emissiveHex,
    emissive: emissiveHex,
    emissiveIntensity: 2.0,
    roughness: 0.15,
  });

  // Articulated legs (Capsules for smooth silhouette instead of rigid boxes)
  const legGeo = new THREE.CapsuleGeometry(0.17, 0.56, 6, 12);
  const leftLeg = new THREE.Group();
  leftLeg.position.set(-0.24, 0.72, 0);
  const leftLegMesh = new THREE.Mesh(legGeo, armorMat);
  leftLegMesh.position.y = -0.34;
  leftLegMesh.castShadow = true;
  leftLeg.add(leftLegMesh);
  body.add(leftLeg);

  const rightLeg = new THREE.Group();
  rightLeg.position.set(0.24, 0.72, 0);
  const rightLegMesh = new THREE.Mesh(legGeo, armorMat);
  rightLegMesh.position.y = -0.34;
  rightLegMesh.castShadow = true;
  rightLeg.add(rightLegMesh);
  body.add(rightLeg);

  // Sculpted Lathe torso / robe depending on role
  const isRobed = preset === 'MAGE_ROBE' || preset === 'ENCHANTER';
  const torsoProfile = isRobed
    ? [
        new THREE.Vector2(0.68, 0.12),
        new THREE.Vector2(0.42, 0.85),
        new THREE.Vector2(0.32, 1.25),
        new THREE.Vector2(0.52, 1.72),
        new THREE.Vector2(0.22, 1.92),
      ]
    : [
        new THREE.Vector2(0.36, 0.85),
        new THREE.Vector2(0.42, 1.2),
        new THREE.Vector2(preset === 'COLOSSUS' ? 0.74 : 0.56, 1.68),
        new THREE.Vector2(0.28, 1.94),
      ];
  const torso = new THREE.Mesh(new THREE.LatheGeometry(torsoProfile, 16), armorMat);
  torso.castShadow = true;
  body.add(torso);

  // Smooth shoulder pauldrons
  const pauldronGeo = new THREE.SphereGeometry(preset === 'COLOSSUS' ? 0.42 : 0.28, 12, 10);
  for (const side of [-1, 1]) {
    const p = new THREE.Mesh(pauldronGeo, trimMat);
    p.position.set(side * (preset === 'COLOSSUS' ? 0.74 : 0.56), 1.74, 0);
    p.scale.set(1.1, 0.75, 1.15);
    p.castShadow = true;
    body.add(p);
  }

  // Flowing stylized cape / scarf
  const cape = new THREE.Mesh(
    new THREE.PlaneGeometry(0.85, 1.35, 3, 5),
    new THREE.MeshStandardMaterial({ color: primaryHex, side: THREE.DoubleSide, roughness: 0.7 }),
  );
  cape.position.set(0, 1.18, -0.45);
  cape.rotation.x = 0.28;
  body.add(cape);

  // Smooth sculpted head + glowing visor/crown
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.34, 14, 12), trimMat);
  head.position.y = 2.24;
  head.castShadow = true;
  body.add(head);

  const visor = new THREE.Mesh(new THREE.TorusGeometry(0.26, 0.055, 8, 18, Math.PI), glowMat);
  visor.position.set(0, 2.28, 0.14);
  visor.rotation.x = Math.PI / 2;
  body.add(visor);

  // Left arm + optional Tank shield
  const leftArm = new THREE.Group();
  leftArm.position.set(-0.62, 1.62, 0);
  const armGeo = new THREE.CapsuleGeometry(0.13, 0.48, 6, 10);
  const leftArmMesh = new THREE.Mesh(armGeo, trimMat);
  leftArmMesh.position.y = -0.28;
  leftArm.add(leftArmMesh);
  if (preset === 'COLOSSUS') {
    const shield = new THREE.Mesh(new THREE.CylinderGeometry(0.65, 0.52, 0.16, 8), trimMat);
    shield.rotation.x = Math.PI / 2;
    shield.position.set(-0.22, -0.35, 0.35);
    leftArm.add(shield);
  }
  body.add(leftArm);

  // Right arm + Role-specific weapon
  const weaponPivot = new THREE.Group();
  weaponPivot.position.set(0.64, 1.62, 0.1);
  const rightArmMesh = new THREE.Mesh(armGeo, trimMat);
  rightArmMesh.position.y = -0.28;
  weaponPivot.add(rightArmMesh);

  if (preset === 'MAGE_ROBE' || preset === 'ENCHANTER') {
    const staff = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.06, 2.3, 8), trimMat);
    staff.rotation.x = Math.PI / 3.2;
    staff.position.set(0, -0.1, 0.65);
    weaponPivot.add(staff);
    const orb = new THREE.Mesh(new THREE.IcosahedronGeometry(0.24, 1), glowMat);
    orb.position.set(0, 0.42, 1.48);
    weaponPivot.add(orb);
  } else if (preset === 'RANGER') {
    const bow = new THREE.Mesh(new THREE.TorusGeometry(0.68, 0.05, 8, 18, Math.PI * 1.15), glowMat);
    bow.rotation.y = Math.PI / 2;
    bow.position.set(0, -0.2, 0.65);
    weaponPivot.add(bow);
  } else if (preset === 'BLADE_ASSASSIN') {
    const dagger = new THREE.Mesh(new THREE.ConeGeometry(0.14, 1.05, 6), glowMat);
    dagger.rotation.x = Math.PI / 2;
    dagger.position.set(0, -0.32, 0.72);
    weaponPivot.add(dagger);
  } else {
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 2.2, 8), trimMat);
    shaft.rotation.x = Math.PI / 2.6;
    shaft.position.set(0, -0.05, 0.6);
    weaponPivot.add(shaft);
    const blade = new THREE.Mesh(new THREE.ConeGeometry(0.24, 0.95, 6), glowMat);
    blade.rotation.x = Math.PI / 2.6;
    blade.position.set(0, 0.45, 1.55);
    weaponPivot.add(blade);
  }
  body.add(weaponPivot);

  // Shield bubble
  const shieldSphere = new THREE.Mesh(
    new THREE.SphereGeometry(1.55, 22, 16),
    new THREE.MeshBasicMaterial({ color: 0x818cf8, transparent: true, opacity: 0.26, depthWrite: false }),
  );
  shieldSphere.position.y = 1.4;
  shieldSphere.visible = false;
  root.add(shieldSphere);

  const rig: ChampionRig = { root, body, leftLeg, rightLeg, leftArm, weaponPivot, cape, shieldSphere };

  // Auto-upgrade to rigged Blender `.glb` asset when present in client/public/models/<slug>.glb
  if (slug) {
    loadOptionalGlb(slug).then((gltf) => {
      if (!gltf) return;
      const { root: glbRoot, animator } = prepareAnimatedGlbInstance(gltf, 1, 'Idle');
      body.clear();
      body.position.set(0, 0, 0);
      body.add(glbRoot);
      if (animator) rig.animator = animator;
    });
  }

  return rig;
}
