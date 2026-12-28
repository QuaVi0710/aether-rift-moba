import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { clone as cloneSkeleton } from 'three/examples/jsm/utils/SkeletonUtils.js';

const loader = new GLTFLoader();
const gltfCache = new Map<string, Promise<GLTF | null>>();

/**
 * Loads an optional Blender-exported `.glb` from `/models/<name>.glb`.
 * Returns null cleanly if no custom `.glb` asset exists yet, allowing procedural fallback rigs.
 */
export function loadOptionalGlb(modelName: string): Promise<GLTF | null> {
  const cached = gltfCache.get(modelName);
  if (cached) return cached;

  const url = `/models/${modelName}.glb`;
  const promise = fetch(url, { method: 'HEAD' })
    .then((res) => {
      const ct = res.headers.get('content-type') ?? '';
      if (!res.ok || ct.includes('text/html')) return null;
      return loader.loadAsync(url);
    })
    .catch(() => null);

  gltfCache.set(modelName, promise);
  return promise;
}

/** Lightweight wrapper around THREE.AnimationMixer with locomotion blending & one-shot triggers. */
export class GlbAnimator {
  private readonly mixer: THREE.AnimationMixer;
  private readonly actions = new Map<string, THREE.AnimationAction>();
  private locomotion = 'Idle';
  private active: THREE.AnimationAction | null = null;
  private oneShotRemaining = 0;

  constructor(root: THREE.Object3D, clips: THREE.AnimationClip[], initialClip = 'Idle') {
    this.mixer = new THREE.AnimationMixer(root);
    for (const clip of clips) {
      this.actions.set(clip.name, this.mixer.clipAction(clip));
    }
    const start = this.actions.has(initialClip) ? initialClip : clips[0]?.name;
    if (start) {
      this.locomotion = start;
      const act = this.actions.get(start)!;
      act.play();
      this.active = act;
    }
  }

  has(name: string): boolean {
    return this.actions.has(name);
  }

  /** Sets the looping base state (e.g. 'Idle' | 'Run' | 'Attack'). */
  setLocomotion(name: string, fadeSec = 0.14) {
    const resolved = this.actions.has(name) ? name : this.actions.has('Idle') ? 'Idle' : this.locomotion;
    if (resolved === this.locomotion && this.oneShotRemaining <= 0) return;
    this.locomotion = resolved;
    if (this.oneShotRemaining <= 0) {
      this.transitionTo(resolved, THREE.LoopRepeat, fadeSec);
    }
  }

  /** Plays a one-shot action ('Attack' | 'Cast') and returns smoothly to current locomotion. */
  trigger(name: string, fadeSec = 0.08) {
    const targetName = this.actions.has(name) ? name : name === 'Cast' && this.actions.has('Attack') ? 'Attack' : null;
    if (!targetName) return;
    const act = this.actions.get(targetName)!;
    this.oneShotRemaining = Math.max(0.18, act.getClip().duration - 0.06);
    this.transitionTo(targetName, THREE.LoopOnce, fadeSec);
  }

  update(dt: number) {
    if (this.oneShotRemaining > 0) {
      this.oneShotRemaining -= dt;
      if (this.oneShotRemaining <= 0) {
        this.oneShotRemaining = 0;
        this.transitionTo(this.locomotion, THREE.LoopRepeat, 0.12);
      }
    }
    this.mixer.update(dt);
  }

  private transitionTo(name: string, loop: THREE.AnimationActionLoopStyles, fadeSec: number) {
    const next = this.actions.get(name);
    if (!next) return;
    if (this.active === next && loop === THREE.LoopRepeat) return;
    next.reset();
    next.setLoop(loop, loop === THREE.LoopOnce ? 1 : Infinity);
    next.clampWhenFinished = loop === THREE.LoopOnce;
    next.enabled = true;
    next.play();
    if (this.active && this.active !== next) {
      this.active.crossFadeTo(next, fadeSec, false);
    }
    this.active = next;
  }
}

/** Clones a loaded GLTF scene using SkeletonUtils so SkinnedMesh rigs stay bound, and attaches an optional GlbAnimator. */
export function prepareAnimatedGlbInstance(
  gltf: GLTF,
  scale = 1,
  initialClip = 'Idle',
): { root: THREE.Group; animator: GlbAnimator | null } {
  const clone = cloneSkeleton(gltf.scene);
  clone.scale.setScalar(scale);
  clone.traverse((obj) => {
    if (obj instanceof THREE.Mesh) {
      obj.castShadow = true;
      obj.receiveShadow = true;
      obj.frustumCulled = false;
    }
  });
  const wrapper = new THREE.Group();
  wrapper.add(clone);
  const animator = gltf.animations.length > 0 ? new GlbAnimator(clone, gltf.animations, initialClip) : null;
  return { root: wrapper, animator };
}

/** Clones a loaded GLTF scene with shadow casting enabled for MOBA lighting. */
export function prepareGlbInstance(gltf: GLTF, scale = 1): THREE.Group {
  return prepareAnimatedGlbInstance(gltf, scale).root;
}
