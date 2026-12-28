import * as THREE from 'three';
import { MAP_DATA } from '@moba/shared';

/** Inject stylized Fresnel rim lighting into MeshStandardMaterial for crisp MOBA readability. */
export function createStylizedRimMaterial(opts: {
  color: number | string;
  rimColor: number | string;
  rimPower?: number;
  rimIntensity?: number;
  emissive?: number | string;
  emissiveIntensity?: number;
  roughness?: number;
  metalness?: number;
}): THREE.MeshStandardMaterial {
  const mat = new THREE.MeshStandardMaterial({
    color: opts.color,
    emissive: opts.emissive ?? 0x000000,
    emissiveIntensity: opts.emissiveIntensity ?? 0,
    roughness: opts.roughness ?? 0.65,
    metalness: opts.metalness ?? 0.15,
  });

  const rimColor = new THREE.Color(opts.rimColor);
  const rimPower = opts.rimPower ?? 2.6;
  const rimIntensity = opts.rimIntensity ?? 0.65;

  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uRimColor = { value: rimColor };
    shader.uniforms.uRimPower = { value: rimPower };
    shader.uniforms.uRimIntensity = { value: rimIntensity };

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform vec3 uRimColor;
        uniform float uRimPower;
        uniform float uRimIntensity;`,
      )
      .replace(
        '#include <dithering_fragment>',
        `float rimNdotV = clamp(dot(normalize(vNormal), normalize(vViewPosition)), 0.0, 1.0);
        float rimFactor = pow(1.0 - rimNdotV, uRimPower) * uRimIntensity;
        gl_FragColor.rgb += uRimColor * rimFactor;
        #include <dithering_fragment>`,
      );
  };
  mat.customProgramCacheKey = () => `rim_${rimPower}_${rimIntensity}_${rimColor.getHexString()}`;
  return mat;
}

/** Custom GLSL flowing river shader with animated dual ripples, sun specular, and shoreline foam. */
export function createRiverWaterMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: {
      uTime: { value: 0 },
      uShallowColor: { value: new THREE.Color('#22b8cf') },
      uDeepColor: { value: new THREE.Color('#0c4a6e') },
      uFoamColor: { value: new THREE.Color('#bae6fd') },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vWorldPos;
      uniform float uTime;
      void main() {
        vUv = uv;
        vec3 pos = position;
        pos.y += sin(pos.x * 0.6 + uTime * 2.1) * 0.04 + cos(pos.y * 0.5 - uTime * 1.7) * 0.04;
        vec4 world = modelMatrix * vec4(pos, 1.0);
        vWorldPos = world.xyz;
        gl_Position = projectionMatrix * viewMatrix * world;
      }
    `,
    fragmentShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vWorldPos;
      uniform float uTime;
      uniform vec3 uShallowColor;
      uniform vec3 uDeepColor;
      uniform vec3 uFoamColor;

      float wave(vec2 p, float t) {
        return sin(p.x * 1.8 + t * 2.2) * 0.5 + cos(p.y * 2.4 - t * 1.6) * 0.5;
      }

      void main() {
        // Flow diagonally along the river
        vec2 flowUv = vec2(vWorldPos.x - vWorldPos.z, vWorldPos.x + vWorldPos.z) * 0.12;
        float w1 = wave(flowUv + vec2(uTime * 0.35, 0.0), uTime);
        float w2 = wave(flowUv * 1.7 - vec2(uTime * 0.25, uTime * 0.15), -uTime * 0.8);
        float caustic = smoothstep(0.35, 0.92, (w1 + w2) * 0.5 + 0.5);

        float edgeDist = abs(vUv.y - 0.5) * 2.0;
        float shoreFade = 1.0 - smoothstep(0.78, 1.0, edgeDist);
        float foam = smoothstep(0.66, 0.88, edgeDist + w1 * 0.08) * shoreFade;
        float glint = pow(max(0.0, caustic), 4.0) * 0.35;

        vec3 col = mix(uDeepColor, uShallowColor, 0.44 + caustic * 0.44);
        col += uFoamColor * glint;
        col = mix(col, uFoamColor, foam * 0.62);

        gl_FragColor = vec4(col, shoreFade * 0.82);
      }
    `,
  });
}

/** Custom GLSL swaying bush shader with hand-painted root-to-tip gradient & fade-on-enter stealth feedback. */
export function createBushMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    side: THREE.DoubleSide,
    uniforms: {
      uTime: { value: 0 },
      uPlayerPos: { value: new THREE.Vector3(-999, 0, -999) },
      uBaseColor: { value: new THREE.Color('#10321d') },
      uMidColor: { value: new THREE.Color('#27622f') },
      uTipColor: { value: new THREE.Color('#5a983e') },
    },
    vertexShader: /* glsl */ `
      varying float vHeight;
      varying vec3 vWorldPos;
      uniform float uTime;
      void main() {
        vHeight = clamp(position.y / 1.9, 0.0, 1.0);
        vec3 pos = position;
        vec4 worldBase = modelMatrix * vec4(pos, 1.0);
        float sway = sin(uTime * 2.4 + worldBase.x * 0.65 + worldBase.z * 0.55) * 0.14 * vHeight;
        pos.x += sway;
        pos.z += sway * 0.6;
        vec4 world = modelMatrix * vec4(pos, 1.0);
        vWorldPos = world.xyz;
        gl_Position = projectionMatrix * viewMatrix * world;
      }
    `,
    fragmentShader: /* glsl */ `
      varying float vHeight;
      varying vec3 vWorldPos;
      uniform vec3 uPlayerPos;
      uniform vec3 uBaseColor;
      uniform vec3 uMidColor;
      uniform vec3 uTipColor;

      void main() {
        vec3 col = mix(uBaseColor, uMidColor, smoothstep(0.0, 0.55, vHeight));
        col = mix(col, uTipColor, smoothstep(0.5, 1.0, vHeight));
        float d = distance(vWorldPos.xz, uPlayerPos.xz);
        // Smoothly fade semi-transparent when player enters this bush cluster
        float alpha = mix(0.32, 0.96, smoothstep(2.4, 4.8, d));
        gl_FragColor = vec4(col, alpha);
      }
    `,
  });
}

/** Generate a stylized hand-painted 1024x1024 canvas texture for the 5v5 Rift terrain. */
export function createPaintedRiftTexture(): THREE.CanvasTexture {
  const size = 1024;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const scale = size / MAP_DATA.size;
  const toPx = (v: number) => v * scale;

  // Base stylized jungle meadow gradient (Blue cool emerald -> Red warm moss)
  const bg = ctx.createLinearGradient(0, 0, size, size);
  bg.addColorStop(0, '#1e4638');
  bg.addColorStop(0.5, '#254f36');
  bg.addColorStop(1, '#31442c');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, size, size);

  // Subtle hand-painted grass dabs
  for (let i = 0; i < 1800; i++) {
    const x = ((i * 73.13) % 1) * size;
    const y = ((i * 191.77) % 1) * size;
    const r = 8 + (i % 18);
    ctx.fillStyle = i % 2 === 0 ? 'rgba(74, 222, 128, 0.045)' : 'rgba(15, 38, 28, 0.08)';
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }

  // Draw the 3 stone/dirt lanes
  const drawLane = (pts: Array<{ x: number; z: number }>, widthWorld: number, color: string) => {
    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = color;
    ctx.lineWidth = widthWorld * scale;
    ctx.beginPath();
    pts.forEach((p, idx) => {
      if (idx === 0) ctx.moveTo(toPx(p.x), toPx(p.z));
      else ctx.lineTo(toPx(p.x), toPx(p.z));
    });
    ctx.stroke();
    ctx.restore();
  };

  for (const key of ['TOP', 'MID', 'BOT'] as const) {
    drawLane(MAP_DATA.laneWaypoints[key], 14.5, '#3b5239'); // grass shoulder
    drawLane(MAP_DATA.laneWaypoints[key], 11.2, '#7d745c'); // lane border stone
    drawLane(MAP_DATA.laneWaypoints[key], 9.0, '#968b6f'); // inner lane path
  }

  // River bed groove (diagonal x + z = 150)
  ctx.save();
  ctx.strokeStyle = '#0f394a';
  ctx.lineWidth = 14.5 * scale;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(toPx(18), toPx(132));
  ctx.lineTo(toPx(132), toPx(18));
  ctx.stroke();
  ctx.restore();

  // Blue & Red Base stone courtyards
  const drawBase = (x: number, z: number, outer: string, inner: string, accent: string) => {
    ctx.save();
    const grad = ctx.createRadialGradient(toPx(x), toPx(z), toPx(6), toPx(x), toPx(z), toPx(36));
    grad.addColorStop(0, inner);
    grad.addColorStop(0.75, outer);
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(toPx(x), toPx(z), toPx(36), 0, Math.PI * 2);
    ctx.fill();

    // Base courtyard ring
    ctx.strokeStyle = accent;
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(toPx(x), toPx(z), toPx(22), 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  };

  drawBase(16, 16, '#334155', '#1e3a5f', 'rgba(56, 189, 248, 0.45)');
  drawBase(134, 134, '#3f2e32', '#4c1d24', 'rgba(248, 113, 113, 0.45)');

  // Jungle camp clearings + Baron/Dragon pits
  for (const camp of MAP_DATA.jungleCamps) {
    ctx.save();
    ctx.fillStyle =
      camp.kind === 'BARON'
        ? 'rgba(88, 28, 135, 0.55)'
        : camp.kind === 'DRAGON'
          ? 'rgba(180, 83, 9, 0.45)'
          : 'rgba(115, 102, 76, 0.45)';
    ctx.beginPath();
    ctx.arc(toPx(camp.x), toPx(camp.z), toPx(camp.radius), 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}
