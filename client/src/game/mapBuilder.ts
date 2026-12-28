import * as THREE from 'three';
import { MAP_DATA, getRiftElevation, type TurretSpec } from '@moba/shared';
import {
  createBushMaterial,
  createPaintedRiftTexture,
  createRiverWaterMaterial,
  createStylizedRimMaterial,
} from './shaders.ts';
import { loadOptionalGlb, prepareAnimatedGlbInstance, type GlbAnimator } from './modelLoader.ts';

export interface TurretVisual {
  spec: TurretSpec;
  group: THREE.Group;
  pillar: THREE.Mesh;
  crystal: THREE.Mesh;
  rangeRing: THREE.Mesh;
  rangeMat: THREE.MeshBasicMaterial;
  hpBarBg: THREE.Mesh;
  hpBarFill: THREE.Mesh;
  laserLine: THREE.Line;
  // Runtime combat state (authoritative server overwrites when online; local sandbox uses directly when offline)
  hp: number;
  maxHp: number;
  armor: number;
  alive: boolean;
  attackCooldown: number;
  consecutiveShots: number;
  targetPos: THREE.Vector3 | null;
  animator?: GlbAnimator;
}

export interface StructureVisual {
  id: string;
  team: 'BLUE' | 'RED';
  x: number;
  z: number;
  crystal: THREE.Mesh;
  meshHolder?: THREE.Group;
  hpBarBg: THREE.Mesh;
  hpBarFill: THREE.Mesh;
  hp: number;
  maxHp: number;
  alive: boolean;
  animator?: GlbAnimator;
}

export interface BuiltMap {
  root: THREE.Group;
  ground: THREE.Mesh;
  waterMat: THREE.ShaderMaterial;
  bushMat: THREE.ShaderMaterial;
  nexuses: StructureVisual[];
  inhibitors: StructureVisual[];
  turrets: TurretVisual[];
  markers: Map<string, THREE.Vector3>;
  terrainMesh?: THREE.Object3D;
  update: (elapsed: number, dt: number, playerPos: THREE.Vector3, cameraPos: THREE.Vector3) => boolean;
}

const TIER_MAX_HP: Record<TurretSpec['tier'], number> = {
  OUTER: 3500,
  INNER: 4000,
  INHIBITOR: 4200,
  NEXUS: 3800,
};

export function buildRiftMap(): BuiltMap {
  const root = new THREE.Group();
  const legacyEnv = new THREE.Group();
  root.add(legacyEnv);
  const markers = new Map<string, THREE.Vector3>();
  const S = MAP_DATA.size;

  // 1. Fallback flat ground plane (hidden automatically once sculpted `rift_map_5v5.glb` loads)
  const groundGeo = new THREE.PlaneGeometry(S, S, 1, 1);
  groundGeo.rotateX(-Math.PI / 2);
  const groundMat = new THREE.MeshStandardMaterial({
    map: createPaintedRiftTexture(),
    roughness: 0.9,
    metalness: 0.04,
  });
  const ground = new THREE.Mesh(groundGeo, groundMat);
  ground.position.set(S / 2, 0, S / 2);
  ground.receiveShadow = true;
  legacyEnv.add(ground);

  // 2. Flowing GLSL River shader (applied to fallback river & upgraded onto `River_Water` inside `rift_map_5v5.glb`)
  const waterMat = createRiverWaterMaterial();
  const riverGeo = new THREE.PlaneGeometry(148, 13.5, 48, 8);
  riverGeo.rotateX(-Math.PI / 2);
  const river = new THREE.Mesh(riverGeo, waterMat);
  river.position.set(S / 2, 0.08, S / 2);
  river.rotation.y = Math.PI / 4;
  legacyEnv.add(river);

  // 3. Fountains & Rotating Nexus Crystals (with 3D HP bars)
  const nexuses: StructureVisual[] = [];
  for (const team of ['BLUE', 'RED'] as const) {
    const f = MAP_DATA.fountains[team];
    const n = MAP_DATA.nexuses[team];
    const teamColor = team === 'BLUE' ? 0x38bdf8 : 0xf43f5e;

    const fPad = new THREE.Mesh(
      new THREE.CylinderGeometry(f.radius, f.radius + 0.8, 0.35, 24),
      createStylizedRimMaterial({
        color: team === 'BLUE' ? 0x1e3a5f : 0x4c1d24,
        rimColor: teamColor,
        emissive: teamColor,
        emissiveIntensity: 0.4,
      }),
    );
    fPad.position.set(f.x, 0.18, f.z);
    fPad.receiveShadow = true;
    legacyEnv.add(fPad);

    const nexusGroup = new THREE.Group();
    nexusGroup.position.set(n.x, getRiftElevation(n.x, n.z), n.z);

    const meshHolder = new THREE.Group();
    nexusGroup.add(meshHolder);

    const base = new THREE.Mesh(
      new THREE.CylinderGeometry(3.4, 4.3, 1.1, 12),
      createStylizedRimMaterial({ color: team === 'BLUE' ? 0x334155 : 0x3f2e32, rimColor: teamColor }),
    );
    base.position.y = 0.55;
    base.castShadow = true;
    base.receiveShadow = true;
    meshHolder.add(base);

    const crystal = new THREE.Mesh(
      new THREE.OctahedronGeometry(2.1, 0),
      new THREE.MeshStandardMaterial({
        color: teamColor,
        emissive: teamColor,
        emissiveIntensity: 1.8,
        roughness: 0.2,
        metalness: 0.3,
      }),
    );
    crystal.position.y = 3.8;
    crystal.castShadow = true;
    meshHolder.add(crystal);

    const hpBarBg = new THREE.Mesh(
      new THREE.PlaneGeometry(4.4, 0.42),
      new THREE.MeshBasicMaterial({ color: 0x0f172a, side: THREE.DoubleSide }),
    );
    hpBarBg.position.set(0, 7.2, 0);
    nexusGroup.add(hpBarBg);

    const hpBarFill = new THREE.Mesh(
      new THREE.PlaneGeometry(4.25, 0.3),
      new THREE.MeshBasicMaterial({ color: teamColor, side: THREE.DoubleSide }),
    );
    hpBarFill.position.set(0, 7.2, 0.03);
    nexusGroup.add(hpBarFill);

    const orbitRing = new THREE.Mesh(
      new THREE.TorusGeometry(3.2, 0.12, 8, 32),
      new THREE.MeshBasicMaterial({ color: teamColor }),
    );
    orbitRing.rotation.x = Math.PI / 2;
    orbitRing.position.y = 1.6;
    meshHolder.add(orbitRing);
    root.add(nexusGroup);

    const nexusVis: StructureVisual = {
      id: `NEXUS_${team}`,
      team,
      x: n.x,
      z: n.z,
      crystal,
      meshHolder,
      hpBarBg,
      hpBarFill,
      hp: 5500,
      maxHp: 5500,
      alive: true,
    };
    nexuses.push(nexusVis);

    void loadOptionalGlb(team === 'BLUE' ? 'nexus_blue' : 'nexus_red').then((gltf) => {
      if (!gltf) return;
      meshHolder.clear();
      const { root: inst, animator } = prepareAnimatedGlbInstance(gltf, 1.08, 'Idle');
      meshHolder.add(inst);
      if (animator) {
        animator.update(Math.random() * 2.5);
        nexusVis.animator = animator;
      }
    });
  }

  // 4. Inhibitors (6 total, with 3D HP bars)
  const inhibitors: StructureVisual[] = [];
  for (const inhib of MAP_DATA.inhibitors) {
    const teamColor = inhib.team === 'BLUE' ? 0x38bdf8 : 0xf43f5e;
    const g = new THREE.Group();
    g.position.set(inhib.x, getRiftElevation(inhib.x, inhib.z), inhib.z);
    const meshHolder = new THREE.Group();
    g.add(meshHolder);

    const pad = new THREE.Mesh(
      new THREE.CylinderGeometry(2.0, 2.5, 0.7, 10),
      createStylizedRimMaterial({ color: 0x334155, rimColor: teamColor }),
    );
    pad.position.y = 0.35;
    pad.castShadow = true;
    meshHolder.add(pad);

    const gem = new THREE.Mesh(
      new THREE.DodecahedronGeometry(1.15, 0),
      new THREE.MeshStandardMaterial({ color: teamColor, emissive: teamColor, emissiveIntensity: 1.4, roughness: 0.25 }),
    );
    gem.position.y = 1.9;
    meshHolder.add(gem);

    const hpBarBg = new THREE.Mesh(
      new THREE.PlaneGeometry(3.0, 0.32),
      new THREE.MeshBasicMaterial({ color: 0x0f172a, side: THREE.DoubleSide }),
    );
    hpBarBg.position.set(0, 4.0, 0);
    g.add(hpBarBg);

    const hpBarFill = new THREE.Mesh(
      new THREE.PlaneGeometry(2.86, 0.22),
      new THREE.MeshBasicMaterial({ color: teamColor, side: THREE.DoubleSide }),
    );
    hpBarFill.position.set(0, 4.0, 0.03);
    g.add(hpBarFill);

    root.add(g);
    const inhibVis: StructureVisual = {
      id: inhib.id,
      team: inhib.team,
      x: inhib.x,
      z: inhib.z,
      crystal: gem,
      meshHolder,
      hpBarBg,
      hpBarFill,
      hp: 4000,
      maxHp: 4000,
      alive: true,
    };
    inhibitors.push(inhibVis);

    void loadOptionalGlb(inhib.team === 'BLUE' ? 'inhibitor_blue' : 'inhibitor_red').then((gltf) => {
      if (!gltf) return;
      meshHolder.clear();
      const { root: inst, animator } = prepareAnimatedGlbInstance(gltf, 1.0, 'Idle');
      meshHolder.add(inst);
      if (animator) {
        animator.update(Math.random() * 2.5);
        inhibVis.animator = animator;
      }
    });
  }

  // 5. All 22 Turrets with World-Space HP Bars, Target Lock Lasers & Danger Range Rings
  const turrets: TurretVisual[] = [];
  const pillarGeo = new THREE.CylinderGeometry(0.95, 1.55, 4.4, 12);
  const crownGeo = new THREE.CylinderGeometry(1.4, 1.0, 1.0, 10);
  const orbGeo = new THREE.OctahedronGeometry(0.85, 0);

  for (const spec of MAP_DATA.turrets) {
    const isBlue = spec.team === 'BLUE';
    const teamColor = isBlue ? 0x38bdf8 : 0xf43f5e;
    const maxHp = TIER_MAX_HP[spec.tier];
    const group = new THREE.Group();
    const turretY = getRiftElevation(spec.x, spec.z);
    group.position.set(spec.x, turretY, spec.z);

    const meshContainer = new THREE.Group();
    group.add(meshContainer);

    const pillar = new THREE.Mesh(
      pillarGeo,
      createStylizedRimMaterial({ color: isBlue ? 0x475569 : 0x57363b, rimColor: teamColor }),
    );
    pillar.position.y = 2.2;
    pillar.castShadow = true;
    pillar.receiveShadow = true;
    meshContainer.add(pillar);

    const crown = new THREE.Mesh(
      crownGeo,
      createStylizedRimMaterial({ color: isBlue ? 0x64748b : 0x6b3f46, rimColor: teamColor }),
    );
    crown.position.y = 4.6;
    crown.castShadow = true;
    meshContainer.add(crown);

    const crystal = new THREE.Mesh(
      orbGeo,
      new THREE.MeshStandardMaterial({ color: teamColor, emissive: teamColor, emissiveIntensity: 1.7, roughness: 0.2 }),
    );
    crystal.position.y = 5.9;
    meshContainer.add(crystal);

    // Upgrade seamlessly to our rigged & baked AAA Blender Guardian Turret (.glb)
    const turretSlotIndex = turrets.length;
    loadOptionalGlb(isBlue ? 'turret_blue' : 'turret_red').then((gltf) => {
      if (!gltf) return;
      meshContainer.clear();
      const { root: bakedTurret, animator } = prepareAnimatedGlbInstance(gltf, 0.92, 'Idle');
      // Face enemy side diagonally along the Rift
      bakedTurret.rotation.y = isBlue ? Math.PI / 4 : -Math.PI * 0.75;
      meshContainer.add(bakedTurret);
      if (animator && turrets[turretSlotIndex]) {
        animator.update(Math.random() * 3.0);
        turrets[turretSlotIndex].animator = animator;
      }
    });

    // Floating 3D HP bar above turret crystal
    const hpBarBg = new THREE.Mesh(
      new THREE.PlaneGeometry(3.4, 0.38),
      new THREE.MeshBasicMaterial({ color: 0x0f172a, side: THREE.DoubleSide }),
    );
    hpBarBg.position.set(0, 7.4, 0);
    group.add(hpBarBg);

    const hpBarFill = new THREE.Mesh(
      new THREE.PlaneGeometry(3.25, 0.26),
      new THREE.MeshBasicMaterial({ color: isBlue ? 0x38bdf8 : 0xef4444, side: THREE.DoubleSide }),
    );
    hpBarFill.position.set(0, 7.4, 0.03);
    group.add(hpBarFill);

    // Ground danger ring
    const rangeMat = new THREE.MeshBasicMaterial({
      color: isBlue ? 0x38bdf8 : 0xfbbf24,
      transparent: true,
      opacity: isBlue ? 0.0 : 0.22,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const rangeRing = new THREE.Mesh(
      new THREE.RingGeometry(spec.attackRange - 0.22, spec.attackRange, 48),
      rangeMat,
    );
    rangeRing.rotation.x = -Math.PI / 2;
    rangeRing.position.y = 0.09;
    group.add(rangeRing);

    // Targeting laser line (world space, attached to root)
    const laserGeo = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(spec.x, 5.9, spec.z),
      new THREE.Vector3(spec.x, 5.9, spec.z),
    ]);
    const laserLine = new THREE.Line(
      laserGeo,
      new THREE.LineBasicMaterial({ color: isBlue ? 0x38bdf8 : 0xef4444, transparent: true, opacity: 0.85 }),
    );
    laserLine.visible = false;
    root.add(laserLine);

    root.add(group);
    turrets.push({
      spec,
      group,
      pillar,
      crystal,
      rangeRing,
      rangeMat,
      hpBarBg,
      hpBarFill,
      laserLine,
      hp: maxHp,
      maxHp,
      armor: 50,
      alive: true,
      attackCooldown: 0,
      consecutiveShots: 0,
      targetPos: null,
    });
  }

  // 6. Instanced Jungle Rock Pillars + Trees
  const rockPositions: Array<{ x: number; z: number; sx: number; sy: number; sz: number; rot: number }> = [];
  const treePositions: Array<{ x: number; z: number; scale: number; rot: number }> = [];

  for (const wall of MAP_DATA.jungleWalls) {
    rockPositions.push({
      x: wall.x,
      z: wall.z,
      sx: wall.radius * 0.92,
      sy: 3.4,
      sz: wall.radius * 0.92,
      rot: wall.x * 0.3,
    });
    for (let i = 0; i < 6; i++) {
      const angle = (i / 6) * Math.PI * 2 + wall.z * 0.1;
      const dist = wall.radius * 0.72;
      treePositions.push({
        x: wall.x + Math.cos(angle) * dist,
        z: wall.z + Math.sin(angle) * dist,
        scale: 0.85 + ((i * 37) % 10) * 0.05,
        rot: angle,
      });
    }
  }

  for (let i = 6; i < S - 6; i += 6) {
    if (i > 34) {
      treePositions.push({ x: 2.5, z: i, scale: 1.15, rot: i });
      treePositions.push({ x: i, z: 2.5, scale: 1.15, rot: i * 1.3 });
    }
    if (i < S - 34) {
      treePositions.push({ x: S - 2.5, z: i, scale: 1.15, rot: i });
      treePositions.push({ x: i, z: S - 2.5, scale: 1.15, rot: i * 1.3 });
    }
  }

  const dummy = new THREE.Object3D();

  const rockMesh = new THREE.InstancedMesh(
    new THREE.IcosahedronGeometry(1, 1),
    createStylizedRimMaterial({ color: 0x475569, rimColor: 0x94a3b8, rimIntensity: 0.35, roughness: 0.88 }),
    rockPositions.length,
  );
  rockMesh.castShadow = true;
  rockMesh.receiveShadow = true;
  rockPositions.forEach((r, i) => {
    dummy.position.set(r.x, r.sy * 0.42, r.z);
    dummy.rotation.set(0.15, r.rot, 0.1);
    dummy.scale.set(r.sx, r.sy * 0.65, r.sz);
    dummy.updateMatrix();
    rockMesh.setMatrixAt(i, dummy.matrix);
  });
  legacyEnv.add(rockMesh);

  const trunkMesh = new THREE.InstancedMesh(
    new THREE.CylinderGeometry(0.28, 0.44, 2.2, 8),
    new THREE.MeshStandardMaterial({ color: 0x5c4033, roughness: 0.9 }),
    treePositions.length,
  );
  const canopyMesh = new THREE.InstancedMesh(
    new THREE.ConeGeometry(1.75, 4.4, 9),
    createStylizedRimMaterial({ color: 0x166534, rimColor: 0x4ade80, rimIntensity: 0.4, roughness: 0.8 }),
    treePositions.length,
  );
  canopyMesh.castShadow = true;
  canopyMesh.receiveShadow = true;

  treePositions.forEach((t, i) => {
    dummy.position.set(t.x, 1.1 * t.scale, t.z);
    dummy.rotation.set(0, t.rot, 0);
    dummy.scale.setScalar(t.scale);
    dummy.updateMatrix();
    trunkMesh.setMatrixAt(i, dummy.matrix);

    dummy.position.set(t.x, 3.3 * t.scale, t.z);
    dummy.updateMatrix();
    canopyMesh.setMatrixAt(i, dummy.matrix);
  });
  legacyEnv.add(trunkMesh);
  legacyEnv.add(canopyMesh);

  // Swap placeholder rocks & trees with GPU-instanced baked Blender PBR props (3 draw calls total)
  const extractFirstMesh = (gltf: { scene: THREE.Group }): THREE.Mesh | null => {
    let found: THREE.Mesh | null = null;
    gltf.scene.traverse((obj) => {
      if (!found && obj instanceof THREE.Mesh) found = obj;
    });
    return found;
  };

  void loadOptionalGlb('prop_rock_moss').then((gltf) => {
    const src = gltf ? extractFirstMesh(gltf) : null;
    if (!src) return;
    const instRock = new THREE.InstancedMesh(src.geometry, src.material, rockPositions.length);
    instRock.castShadow = true;
    instRock.receiveShadow = true;
    rockPositions.forEach((r, i) => {
      dummy.position.set(r.x, 0, r.z);
      dummy.rotation.set(0, r.rot, 0);
      const sc = r.sx * 0.52;
      dummy.scale.set(sc, sc * 0.92, sc);
      dummy.updateMatrix();
      instRock.setMatrixAt(i, dummy.matrix);
    });
    instRock.instanceMatrix.needsUpdate = true;
    legacyEnv.remove(rockMesh);
    legacyEnv.add(instRock);
  });

  void Promise.all([loadOptionalGlb('prop_tree_pine'), loadOptionalGlb('prop_tree_canopy')]).then(
    ([pineGltf, oakGltf]) => {
      const pineSrc = pineGltf ? extractFirstMesh(pineGltf) : null;
      const oakSrc = oakGltf ? extractFirstMesh(oakGltf) : null;
      if (!pineSrc && !oakSrc) return;
      const pineList = treePositions.filter((_, i) => i % 2 === 0 || !oakSrc);
      const oakList = oakSrc ? treePositions.filter((_, i) => i % 2 === 1 && !!pineSrc) : [];

      if (pineSrc && pineList.length > 0) {
        const instPine = new THREE.InstancedMesh(pineSrc.geometry, pineSrc.material, pineList.length);
        instPine.castShadow = true;
        instPine.receiveShadow = true;
        pineList.forEach((t, i) => {
          dummy.position.set(t.x, 0, t.z);
          dummy.rotation.set(0, t.rot, 0);
          dummy.scale.setScalar(t.scale * 1.15);
          dummy.updateMatrix();
          instPine.setMatrixAt(i, dummy.matrix);
        });
        instPine.instanceMatrix.needsUpdate = true;
        legacyEnv.add(instPine);
      }

      if (oakSrc && oakList.length > 0) {
        const instOak = new THREE.InstancedMesh(oakSrc.geometry, oakSrc.material, oakList.length);
        instOak.castShadow = true;
        instOak.receiveShadow = true;
        oakList.forEach((t, i) => {
          dummy.position.set(t.x, 0, t.z);
          dummy.rotation.set(0, t.rot, 0);
          dummy.scale.setScalar(t.scale * 1.08);
          dummy.updateMatrix();
          instOak.setMatrixAt(i, dummy.matrix);
        });
        instOak.instanceMatrix.needsUpdate = true;
        legacyEnv.add(instOak);
      }

      legacyEnv.remove(trunkMesh);
      legacyEnv.remove(canopyMesh);
    },
  );

  // 7. Swaying GLSL Bushes (fallback clusters hidden once sculpted rift_map_5v5.glb loads)
  const bushMat = createBushMaterial();
  const bladeGeo = new THREE.ConeGeometry(0.95, 2.1, 6);
  bladeGeo.translate(0, 1.05, 0);

  for (const bush of MAP_DATA.bushes) {
    const cluster = new THREE.Group();
    cluster.position.set(bush.x, 0, bush.z);
    for (let i = 0; i < 7; i++) {
      const angle = (i / 7) * Math.PI * 2;
      const dist = i === 0 ? 0 : bush.radius * 0.48;
      const tuft = new THREE.Mesh(bladeGeo, bushMat);
      tuft.position.set(Math.cos(angle) * dist, 0, Math.sin(angle) * dist);
      const sc = i === 0 ? 1.15 : 0.82 + (i % 3) * 0.12;
      tuft.scale.set(sc, sc * 0.95, sc);
      cluster.add(tuft);
    }
    legacyEnv.add(cluster);
  }

  // 8. Baron & Dragon pit rune markers (fallback; sculpted map includes glowing pit arenas)
  for (const camp of MAP_DATA.jungleCamps) {
    if (camp.kind !== 'BARON' && camp.kind !== 'DRAGON') continue;
    const color = camp.kind === 'BARON' ? 0xa855f7 : 0xf59e0b;
    const sigil = new THREE.Mesh(
      new THREE.RingGeometry(camp.radius - 0.6, camp.radius, 32),
      new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.45, side: THREE.DoubleSide }),
    );
    sigil.rotation.x = -Math.PI / 2;
    sigil.position.set(camp.x, 0.1, camp.z);
    legacyEnv.add(sigil);
  }

  const built: BuiltMap = {
    root,
    ground,
    waterMat,
    bushMat,
    nexuses,
    inhibitors,
    turrets,
    markers,
    update(elapsed, dt, playerPos, cameraPos) {
      waterMat.uniforms.uTime.value = elapsed;
      bushMat.uniforms.uTime.value = elapsed;
      bushMat.uniforms.uPlayerPos.value.copy(playerPos);

      for (const n of nexuses) {
        n.crystal.visible = n.alive;
        if (n.meshHolder) n.meshHolder.visible = n.alive;
        // 3D planes replaced by crisp 2D projected LoL OverheadBarsLayer
        n.hpBarBg.visible = false;
        n.hpBarFill.visible = false;
        if (n.alive) {
          n.animator?.update(dt);
          n.crystal.rotation.y += dt * 0.9;
          n.crystal.position.y = 3.8 + Math.sin(elapsed * 2.2) * 0.25;
        }
      }

      for (const inh of inhibitors) {
        inh.crystal.visible = inh.alive;
        if (inh.meshHolder) inh.meshHolder.visible = inh.alive;
        inh.hpBarBg.visible = false;
        inh.hpBarFill.visible = false;
        if (inh.alive) {
          inh.animator?.update(dt);
          inh.crystal.rotation.y += dt * 1.1;
        }
      }

      let inEnemyTurret = false;
      for (const tv of turrets) {
        tv.hpBarBg.visible = false;
        tv.hpBarFill.visible = false;
        if (!tv.alive) {
          tv.crystal.visible = false;
          tv.rangeRing.visible = false;
          tv.laserLine.visible = false;
          tv.group.children[0].scale.y = 0.22;
          continue;
        }

        tv.animator?.update(dt);
        tv.crystal.rotation.y += dt * 1.4;

        if (tv.targetPos) {
          tv.laserLine.visible = true;
          const posAttr = tv.laserLine.geometry.getAttribute('position') as THREE.BufferAttribute;
          posAttr.setXYZ(0, tv.spec.x, tv.group.position.y + 5.9, tv.spec.z);
          posAttr.setXYZ(1, tv.targetPos.x, tv.targetPos.y, tv.targetPos.z);
          posAttr.needsUpdate = true;
        } else {
          tv.laserLine.visible = false;
        }

        if (tv.spec.team === 'RED') {
          const dist = Math.hypot(playerPos.x - tv.spec.x, playerPos.z - tv.spec.z);
          if (dist <= tv.spec.attackRange) {
            inEnemyTurret = true;
            tv.rangeMat.color.setHex(0xef4444);
            tv.rangeMat.opacity = 0.58 + Math.sin(elapsed * 10) * 0.14;
          } else if (dist <= tv.spec.attackRange + 14) {
            tv.rangeMat.color.setHex(0xfbbf24);
            tv.rangeMat.opacity = 0.26;
          } else {
            tv.rangeMat.opacity = 0.08;
          }
        }
      }
      return inEnemyTurret;
    },
  };

  // 9. Auto-upgrade seamlessly to our sculpted 3-tier PBR Summoner's Rift (`rift_map_5v5.glb`)
  void loadOptionalGlb('rift_map_5v5').then((gltf) => {
    if (!gltf) return;
    const mapRoot = gltf.scene.clone(true);
    mapRoot.position.set(S / 2, 0, S / 2);
    mapRoot.updateMatrixWorld(true);

    mapRoot.traverse((obj) => {
      if (obj.name.startsWith('Spawn_')) {
        const wp = new THREE.Vector3();
        obj.getWorldPosition(wp);
        markers.set(obj.name, wp);
        return;
      }
      if (!(obj instanceof THREE.Mesh)) return;
      if (obj.name === 'Terrain_Base') {
        built.terrainMesh = obj;
      }
      if (obj.name === 'River_Water') {
        obj.material = waterMat;
        obj.castShadow = false;
        obj.receiveShadow = true;
      } else if (obj.name.startsWith('Bush_')) {
        obj.material = bushMat;
        obj.castShadow = false;
        obj.receiveShadow = true;
      } else if (obj.name.startsWith('BaseRing_') || obj.name.startsWith('RunePath_') || obj.name.endsWith('_RuneRing')) {
        obj.castShadow = false;
        obj.receiveShadow = false;
      } else {
        obj.castShadow = obj.name !== 'Terrain_Base';
        obj.receiveShadow = true;
      }
    });

    legacyEnv.visible = false;
    root.add(mapRoot);
  });

  return built;
}
