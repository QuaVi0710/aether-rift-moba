import * as THREE from 'three';
import { getRiftElevation } from '@moba/shared';

interface ParticleSlot {
  active: boolean;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  age: number;
  maxAge: number;
  size: number;
  color: THREE.Color;
}

export interface ActiveProjectile {
  mesh: THREE.Mesh;
  dir: THREE.Vector3;
  speed: number;
  remainingRange: number;
  radius: number;
  color: number;
  onHit?: (pos: THREE.Vector3) => void;
  targetId?: string;
}

export interface ActiveZoneEffect {
  group: THREE.Group;
  center: THREE.Vector3;
  radius: number;
  age: number;
  duration: number;
  nextPulse: number;
  pulseInterval: number;
  color: number;
  onPulse?: (center: THREE.Vector3, radius: number) => void;
}

/** Pooled GPU-friendly VFX manager: particles, ground indicators, projectiles, and pulsing zones. */
export class VfxManager {
  readonly root = new THREE.Group();
  private readonly maxParticles = 320;
  private readonly particles: ParticleSlot[] = [];
  private readonly particleMesh: THREE.InstancedMesh;
  private readonly sharedProjGeo = new THREE.OctahedronGeometry(0.52, 1);
  private readonly dummy = new THREE.Object3D();

  // Reusable ground decals
  private readonly moveRing: THREE.Mesh;
  private moveRingAge = 99;
  private readonly rangeRing: THREE.Mesh;
  private readonly aoeCircle: THREE.Mesh;
  private readonly linearArrow: THREE.Group;
  private readonly recallRing: THREE.Mesh;

  readonly projectiles: ActiveProjectile[] = [];
  readonly zones: ActiveZoneEffect[] = [];

  constructor() {
    // Pooled glowing particle instances
    const pGeo = new THREE.OctahedronGeometry(0.24, 0);
    const pMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
    this.particleMesh = new THREE.InstancedMesh(pGeo, pMat, this.maxParticles);
    this.particleMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.particleMesh.frustumCulled = false;

    const zeroMatrix = new THREE.Matrix4().makeScale(0, 0, 0);
    for (let i = 0; i < this.maxParticles; i++) {
      this.particles.push({
        active: false,
        pos: new THREE.Vector3(),
        vel: new THREE.Vector3(),
        age: 0,
        maxAge: 0.5,
        size: 1,
        color: new THREE.Color(0xffffff),
      });
      this.particleMesh.setMatrixAt(i, zeroMatrix);
      this.particleMesh.setColorAt(i, new THREE.Color(0xffffff));
    }
    this.root.add(this.particleMesh);

    // Click-to-move ping ring
    this.moveRing = new THREE.Mesh(
      new THREE.RingGeometry(0.35, 0.55, 24),
      new THREE.MeshBasicMaterial({ color: 0x4ade80, transparent: true, opacity: 0.9, side: THREE.DoubleSide }),
    );
    this.moveRing.rotation.x = -Math.PI / 2;
    this.moveRing.visible = false;
    this.root.add(this.moveRing);

    // Outer cast / attack range ring
    this.rangeRing = new THREE.Mesh(
      new THREE.RingGeometry(0.97, 1.0, 64),
      new THREE.MeshBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.55, side: THREE.DoubleSide }),
    );
    this.rangeRing.rotation.x = -Math.PI / 2;
    this.rangeRing.position.y = 0.13;
    this.rangeRing.visible = false;
    this.root.add(this.rangeRing);

    // AoE targeting decal
    this.aoeCircle = new THREE.Mesh(
      new THREE.CircleGeometry(1, 36),
      new THREE.MeshBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.32, side: THREE.DoubleSide }),
    );
    this.aoeCircle.rotation.x = -Math.PI / 2;
    this.aoeCircle.position.y = 0.14;
    this.aoeCircle.visible = false;
    this.root.add(this.aoeCircle);

    // Linear skillshot arrow indicator
    this.linearArrow = new THREE.Group();
    const shaft = new THREE.Mesh(
      new THREE.PlaneGeometry(1, 1),
      new THREE.MeshBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.38, side: THREE.DoubleSide }),
    );
    shaft.rotation.x = -Math.PI / 2;
    shaft.position.set(0, 0.14, 0.5);
    this.linearArrow.add(shaft);
    this.linearArrow.visible = false;
    this.root.add(this.linearArrow);

    // Recall swirling arcane ring
    this.recallRing = new THREE.Mesh(
      new THREE.RingGeometry(1.4, 1.85, 32),
      new THREE.MeshBasicMaterial({ color: 0x60a5fa, transparent: true, opacity: 0.85, side: THREE.DoubleSide }),
    );
    this.recallRing.rotation.x = -Math.PI / 2;
    this.recallRing.position.y = 0.16;
    this.recallRing.visible = false;
    this.root.add(this.recallRing);
  }

  spawnMoveMarker(x: number, z: number, color = 0x4ade80) {
    this.moveRing.position.set(x, getRiftElevation(x, z) + 0.15, z);
    (this.moveRing.material as THREE.MeshBasicMaterial).color.setHex(color);
    this.moveRing.scale.setScalar(1);
    this.moveRing.visible = true;
    this.moveRingAge = 0;
  }

  showAimIndicator(opts: {
    origin: THREE.Vector3;
    target: THREE.Vector3;
    kind: 'LINEAR' | 'AOE' | 'RANGE';
    range: number;
    widthOrRadius: number;
    color?: number;
  }) {
    const col = opts.color ?? 0x38bdf8;
    const oy = getRiftElevation(opts.origin.x, opts.origin.z);
    this.rangeRing.position.set(opts.origin.x, oy + 0.14, opts.origin.z);
    this.rangeRing.scale.setScalar(opts.range);
    (this.rangeRing.material as THREE.MeshBasicMaterial).color.setHex(col);
    this.rangeRing.visible = true;

    this.linearArrow.visible = opts.kind === 'LINEAR';
    this.aoeCircle.visible = opts.kind === 'AOE';

    if (opts.kind === 'LINEAR') {
      const dx = opts.target.x - opts.origin.x;
      const dz = opts.target.z - opts.origin.z;
      const angle = Math.atan2(dx, dz);
      this.linearArrow.position.set(opts.origin.x, oy + 0.15, opts.origin.z);
      this.linearArrow.rotation.y = angle;
      this.linearArrow.scale.set(opts.widthOrRadius, 1, opts.range);
      const shaft = this.linearArrow.children[0] as THREE.Mesh;
      (shaft.material as THREE.MeshBasicMaterial).color.setHex(col);
    } else if (opts.kind === 'AOE') {
      const dx = opts.target.x - opts.origin.x;
      const dz = opts.target.z - opts.origin.z;
      const dist = Math.hypot(dx, dz);
      const clamped = Math.min(dist, opts.range);
      const tx = dist > 0.01 ? opts.origin.x + (dx / dist) * clamped : opts.origin.x;
      const tz = dist > 0.01 ? opts.origin.z + (dz / dist) * clamped : opts.origin.z;
      this.aoeCircle.position.set(tx, getRiftElevation(tx, tz) + 0.15, tz);
      this.aoeCircle.scale.setScalar(opts.widthOrRadius);
      (this.aoeCircle.material as THREE.MeshBasicMaterial).color.setHex(col);
    }
  }

  hideAimIndicator() {
    this.rangeRing.visible = false;
    this.aoeCircle.visible = false;
    this.linearArrow.visible = false;
  }

  setRecallVisual(active: boolean, x: number, z: number, elapsed: number) {
    this.recallRing.visible = active;
    if (active) {
      const ry = getRiftElevation(x, z);
      this.recallRing.position.set(x, ry + 0.16, z);
      this.recallRing.rotation.z = elapsed * 2.5;
      if (Math.random() < 0.35) {
        const angle = Math.random() * Math.PI * 2;
        this.spawnBurst(
          new THREE.Vector3(x + Math.cos(angle) * 1.4, ry + 0.25, z + Math.sin(angle) * 1.4),
          0x60a5fa,
          1,
          2.2,
          0.55,
        );
      }
    }
  }

  spawnBurst(origin: THREE.Vector3, colorHex: number, count = 14, speed = 5, maxAge = 0.45) {
    let spawned = 0;
    for (let i = 0; i < this.maxParticles && spawned < count; i++) {
      const p = this.particles[i];
      if (p.active) continue;
      p.active = true;
      p.age = 0;
      p.maxAge = maxAge * (0.7 + Math.random() * 0.6);
      p.pos.copy(origin);
      const angle = Math.random() * Math.PI * 2;
      const horiz = (0.35 + Math.random() * 0.65) * speed;
      p.vel.set(Math.cos(angle) * horiz, 1.5 + Math.random() * speed * 0.7, Math.sin(angle) * horiz);
      p.size = 0.65 + Math.random() * 0.9;
      p.color.setHex(colorHex);
      spawned++;
    }
  }

  spawnProjectile(opts: {
    origin: THREE.Vector3;
    dir: THREE.Vector3;
    speed: number;
    range: number;
    radius: number;
    color: number;
    targetId?: string;
  }) {
    const mesh = new THREE.Mesh(
      this.sharedProjGeo,
      new THREE.MeshStandardMaterial({
        color: opts.color,
        emissive: opts.color,
        emissiveIntensity: 2.2,
        roughness: 0.15,
      }),
    );
    mesh.scale.setScalar(opts.radius);
    mesh.position.copy(opts.origin);
    this.root.add(mesh);
    this.projectiles.push({
      mesh,
      dir: opts.dir.clone().normalize(),
      speed: opts.speed,
      remainingRange: opts.range,
      radius: opts.radius,
      color: opts.color,
      targetId: opts.targetId,
    });
  }

  spawnZone(opts: {
    center: THREE.Vector3;
    radius: number;
    duration: number;
    pulseInterval: number;
    color: number;
    onPulse?: (center: THREE.Vector3, radius: number) => void;
  }) {
    const group = new THREE.Group();
    group.position.set(opts.center.x, getRiftElevation(opts.center.x, opts.center.z) + 0.16, opts.center.z);

    const fill = new THREE.Mesh(
      new THREE.CircleGeometry(opts.radius, 36),
      new THREE.MeshBasicMaterial({
        color: opts.color,
        transparent: true,
        opacity: 0.24,
        side: THREE.DoubleSide,
        depthWrite: false,
      }),
    );
    fill.rotation.x = -Math.PI / 2;
    group.add(fill);

    const rim = new THREE.Mesh(
      new THREE.RingGeometry(opts.radius - 0.25, opts.radius, 40),
      new THREE.MeshBasicMaterial({
        color: opts.color,
        transparent: true,
        opacity: 0.9,
        side: THREE.DoubleSide,
        depthWrite: false,
      }),
    );
    rim.rotation.x = -Math.PI / 2;
    group.add(rim);

    this.root.add(group);
    this.zones.push({
      group,
      center: opts.center.clone(),
      radius: opts.radius,
      age: 0,
      duration: opts.duration,
      nextPulse: 0.05,
      pulseInterval: opts.pulseInterval,
      color: opts.color,
      onPulse: opts.onPulse,
    });
  }

  update(dt: number, onProjectileCheck: (p: ActiveProjectile) => boolean) {
    // Move ping ring animation
    if (this.moveRing.visible) {
      this.moveRingAge += dt;
      const t = this.moveRingAge / 0.45;
      if (t >= 1) {
        this.moveRing.visible = false;
      } else {
        this.moveRing.scale.setScalar(1 + t * 1.4);
        (this.moveRing.material as THREE.MeshBasicMaterial).opacity = (1 - t) * 0.9;
      }
    }

    // Update projectiles
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const proj = this.projectiles[i];
      const step = proj.speed * dt;
      proj.mesh.position.addScaledVector(proj.dir, step);
      proj.mesh.rotation.y += dt * 8;
      proj.remainingRange -= step;

      if (Math.random() < 0.45) {
        this.spawnBurst(proj.mesh.position, proj.color, 1, 1.5, 0.22);
      }

      const hit = onProjectileCheck(proj);
      if (hit || proj.remainingRange <= 0) {
        this.spawnBurst(proj.mesh.position, proj.color, 12, 4.5, 0.35);
        this.root.remove(proj.mesh);
        (proj.mesh.material as THREE.Material).dispose();
        this.projectiles.splice(i, 1);
      }
    }

    // Update active AoE / Summon zones
    for (let i = this.zones.length - 1; i >= 0; i--) {
      const z = this.zones[i];
      z.age += dt;
      z.group.rotation.y += dt * 1.4;
      if (z.age >= z.nextPulse) {
        z.nextPulse += z.pulseInterval;
        z.onPulse?.(z.center, z.radius);
        this.spawnBurst(new THREE.Vector3(z.center.x, z.group.position.y + 0.35, z.center.z), z.color, 10, 4.0, 0.4);
      }
      if (z.age >= z.duration) {
        z.group.traverse((obj) => {
          if (obj instanceof THREE.Mesh) {
            obj.geometry.dispose();
            (obj.material as THREE.Material).dispose();
          }
        });
        this.root.remove(z.group);
        this.zones.splice(i, 1);
      }
    }

    // Update pooled particles
    let dirty = false;
    for (let i = 0; i < this.maxParticles; i++) {
      const p = this.particles[i];
      if (!p.active) continue;
      dirty = true;
      p.age += dt;
      if (p.age >= p.maxAge) {
        p.active = false;
        this.dummy.scale.set(0, 0, 0);
        this.dummy.updateMatrix();
        this.particleMesh.setMatrixAt(i, this.dummy.matrix);
        continue;
      }
      p.vel.y -= 6.5 * dt;
      p.pos.addScaledVector(p.vel, dt);
      const life = 1 - p.age / p.maxAge;
      this.dummy.position.copy(p.pos);
      this.dummy.rotation.set(p.age * 5, p.age * 7, 0);
      this.dummy.scale.setScalar(p.size * life);
      this.dummy.updateMatrix();
      this.particleMesh.setMatrixAt(i, this.dummy.matrix);
      this.particleMesh.setColorAt(i, p.color);
    }
    if (dirty) {
      this.particleMesh.instanceMatrix.needsUpdate = true;
      if (this.particleMesh.instanceColor) this.particleMesh.instanceColor.needsUpdate = true;
    }
  }
}
