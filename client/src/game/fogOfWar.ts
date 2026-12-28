import * as THREE from 'three';
import { MAP_DATA } from '@moba/shared';

export interface FogVisionCircle {
  x: number;
  z: number;
  radius: number;
}

/**
 * Dynamic 256x256 CanvasTexture Fog of War overlay draped across the 150x150 Rift.
 * Renders soft dark shroud outside allied vision sources at near-zero GPU cost.
 */
export class FogOfWarOverlay {
  readonly mesh: THREE.Mesh;
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private readonly texture: THREE.CanvasTexture;
  private readonly res = 256;

  constructor() {
    this.canvas = document.createElement('canvas');
    this.canvas.width = this.res;
    this.canvas.height = this.res;
    this.ctx = this.canvas.getContext('2d')!;
    this.texture = new THREE.CanvasTexture(this.canvas);
    this.texture.minFilter = THREE.LinearFilter;
    this.texture.magFilter = THREE.LinearFilter;

    const geo = new THREE.PlaneGeometry(MAP_DATA.size, MAP_DATA.size);
    geo.rotateX(-Math.PI / 2);
    const mat = new THREE.MeshBasicMaterial({
      map: this.texture,
      transparent: true,
      depthWrite: false,
      opacity: 0.72,
    });
    this.mesh = new THREE.Mesh(geo, mat);
    this.mesh.position.set(MAP_DATA.size / 2, 0.24, MAP_DATA.size / 2);
    this.mesh.renderOrder = 5;
  }

  update(sources: FogVisionCircle[]) {
    const ctx = this.ctx;
    const S = MAP_DATA.size;
    const scale = this.res / S;

    ctx.globalCompositeOperation = 'source-over';
    ctx.clearRect(0, 0, this.res, this.res);
    ctx.fillStyle = 'rgba(5, 11, 20, 0.92)';
    ctx.fillRect(0, 0, this.res, this.res);

    // Punch soft illuminated holes for each allied vision source
    ctx.globalCompositeOperation = 'destination-out';
    for (const src of sources) {
      const cx = src.x * scale;
      const cy = src.z * scale;
      const r = src.radius * scale;
      const grad = ctx.createRadialGradient(cx, cy, r * 0.62, cx, cy, r);
      grad.addColorStop(0, 'rgba(0,0,0,1)');
      grad.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.fill();
    }
    this.texture.needsUpdate = true;
  }

  dispose() {
    this.texture.dispose();
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
  }
}
