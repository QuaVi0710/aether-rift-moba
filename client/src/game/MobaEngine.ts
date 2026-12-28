import * as THREE from 'three';
import { Client as ColyseusClient, type Room } from 'colyseus.js';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import {
  GAME_CONSTANTS,
  MAP_DATA,
  computeMitigatedDamage,
  computeRawDamage,
  findBushAt,
  findPath,
  findSafeBlinkPoint,
  getRiftElevation,
  getSpawnForTeam,
  resolveMapCollision,
  slideMove,
  type AnnouncerEventPayload,
  type ChampionConfig,
  type GameConfigSnapshot,
  type GraphicsPreset,
  type SkillConfig,
  type SummonerSpellId,
  type Vec2,
} from '@moba/shared';
import { buildRiftMap, type BuiltMap, type TurretVisual } from './mapBuilder.ts';
import { FogOfWarOverlay, type FogVisionCircle } from './fogOfWar.ts';
import { loadOptionalGlb, prepareAnimatedGlbInstance, type GlbAnimator } from './modelLoader.ts';
import { OverheadBarsLayer } from './OverheadBarsLayer.ts';
import { sfx, sfxForArchetype } from './audio.ts';
import { getWsEndpoint } from '../net/endpoint.ts';
import { VfxManager } from './vfx.ts';
import {
  SAMPLE_CHAMPION,
  SAMPLE_SKILLS,
  buildStylizedChampionMesh,
  type ChampionRig,
} from './sampleChampion.ts';
import {
  useGameStore,
  type ActiveSkillUi,
  type AllyPortraitHud,
  type ScoreboardPlayerHud,
  type TargetPriority,
} from '../store/useGameStore.ts';
import { useAppStore, type MatchJoinConfig, type MatchParticipantSummary } from '../store/useAppStore.ts';

type ActiveSkillSlot = 'Q' | 'W' | 'E' | 'R';

interface PracticeEnemy {
  id: string;
  name: string;
  kind: 'CHAMPION' | 'MINION';
  x: number;
  z: number;
  hp: number;
  maxHp: number;
  armor: number;
  mr: number;
  radius: number;
  color: string;
  respawnTimer: number;
  group: THREE.Group;
  rig: ChampionRig;
  hpBarFill: THREE.Mesh;
}

interface LocalTurretBolt {
  mesh: THREE.Mesh;
  damage: number;
  speed: number;
}

const CAMERA_OFFSET = new THREE.Vector3(-14.5, 24.5, -14.5);

export class MobaEngine {
  private readonly container: HTMLElement;
  private readonly matchJoin: MatchJoinConfig | null;
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene: THREE.Scene;
  private readonly camera: THREE.PerspectiveCamera;
  private readonly composer: EffectComposer;
  private readonly bloomPass: UnrealBloomPass;
  private readonly sunLight: THREE.DirectionalLight;
  private readonly map: BuiltMap;
  private readonly fog: FogOfWarOverlay;
  private readonly vfx: VfxManager;
  private readonly overhead: OverheadBarsLayer;
  private playerRig: ChampionRig;
  private readonly raycaster = new THREE.Raycaster();
  private readonly groundPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);

  // Colyseus Authoritative Network state
  private room: Room | null = null;
  private serverConnected = false;
  private gameConfig: GameConfigSnapshot | null = null;
  private currentChamp: ChampionConfig = SAMPLE_CHAMPION;
  private currentSkills: Record<ActiveSkillSlot, SkillConfig> = { ...SAMPLE_SKILLS };
  private readonly remoteRigs = new Map<string, { rig: ChampionRig; slug: string; targetX: number; targetZ: number; targetFacing: number }>();
  private readonly serverMinionMeshes = new Map<string, { group: THREE.Group; hpFill: THREE.Mesh; animator?: GlbAnimator; prevHp: number; combatTimer: number }>();
  private readonly serverMonsterMeshes = new Map<string, { group: THREE.Group; hpFill: THREE.Mesh; animator?: GlbAnimator; prevHp: number; combatTimer: number }>();
  private readonly serverWardMeshes = new Map<string, THREE.Group>();
  private readonly serverProjMeshes = new Map<string, THREE.Mesh>();
  private readonly serverZoneMeshes = new Map<string, THREE.Group>();
  private ownedItemIds: string[] = [];
  private wardCd = 0;
  private blueBuffTimer = 0;
  private redBuffTimer = 0;
  private baronBuffTimer = 0;
  private blueDragons = 0;
  private redDragons = 0;
  private winnerTeam: '' | 'BLUE' | 'RED' = '';
  private announcementTimer: number | null = null;

  private rafId = 0;
  private lastFrameMs = 0;
  private elapsed = 0;
  private hudSyncAccum = 0;
  private fpsFrames = 0;
  private fpsAccum = 0;
  private currentFps = 60;
  private useBloom = true;
  private disposed = false;

  // Player state (authoritative from Colyseus when connected; local sandbox fallback otherwise)
  private playerPos = new THREE.Vector3(64, 0, 64);
  private playerFacing = Math.PI / 4;
  private playerAlive = true;
  private respawnTimer = 0;
  private moveTarget: THREE.Vector3 | null = null;
  private localPath: Vec2[] = [];
  private joystickVec = new THREE.Vector2(0, 0);
  private edgePanVec = new THREE.Vector2(0, 0);
  private cameraTarget = new THREE.Vector3(64, 0, 64);
  private spaceRecenter = false;

  private hp = 1020;
  private maxHp = 1020;
  private shield = 0;
  private shieldTimer = 0;
  private mana = 520;
  private maxMana = 520;
  private level = 6;
  private xp = 180;
  private xpToNext = 680;
  private skillPoints = 2;
  private gold = 1450;
  private kills = 0;
  private deaths = 0;
  private assists = 0;
  private cs = 0;
  private ad = 82;
  private ap = 65;
  private armor = 52;
  private mr = 40;
  private attackSpeed = 0.72;
  private critChance = 0;
  private abilityHaste = 0;
  private moveSpeed = 345;
  private blueKills = 0;
  private redKills = 0;
  private moveSpeedBuffTimer = 0;

  private skillRanks: Record<ActiveSkillSlot, number> = { Q: 2, W: 1, E: 1, R: 1 };
  private skillCooldowns: Record<ActiveSkillSlot, number> = { Q: 0, W: 0, E: 0, R: 0 };
  private summonerSpells: [SummonerSpellId, SummonerSpellId] = ['FLASH', 'HEAL'];
  private summonerCooldowns: [number, number] = [0, 0];
  private attackCooldown = 0;
  private attackAnimTimer = 0;
  private recallElapsed = 0;
  private isRecalling = false;
  private autoAttackTargetId: string | null = null;
  private autoAttackTurretId: string | null = null;
  private lockedTargetId: string | null = null;
  private aimWorldPoint = new THREE.Vector3(70, 0, 70);
  private activeAimSlot: ActiveSkillSlot | null = null;

  private readonly enemies: PracticeEnemy[] = [];
  private readonly localTurretBolts: LocalTurretBolt[] = [];

  constructor(container: HTMLElement, matchJoin: MatchJoinConfig | null = null) {
    this.container = container;
    this.matchJoin = matchJoin;
    const width = Math.max(1, container.clientWidth);
    const height = Math.max(1, container.clientHeight);

    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    this.renderer.setSize(width, height);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;
    container.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color('#09131d');
    this.scene.fog = new THREE.Fog('#0b1724', 58, 125);

    this.camera = new THREE.PerspectiveCamera(44, width / height, 0.5, 220);
    this.camera.position.copy(this.cameraTarget).add(CAMERA_OFFSET);
    this.camera.lookAt(this.cameraTarget);

    const hemi = new THREE.HemisphereLight(0xa5d8ff, 0x1b3b2b, 0.92);
    this.scene.add(hemi);

    this.sunLight = new THREE.DirectionalLight(0xfff1d6, 1.55);
    this.sunLight.castShadow = true;
    this.sunLight.shadow.mapSize.set(2048, 2048);
    this.sunLight.shadow.camera.near = 5;
    this.sunLight.shadow.camera.far = 110;
    const d = 34;
    this.sunLight.shadow.camera.left = -d;
    this.sunLight.shadow.camera.right = d;
    this.sunLight.shadow.camera.top = d;
    this.sunLight.shadow.camera.bottom = -d;
    this.sunLight.shadow.bias = -0.0005;
    this.scene.add(this.sunLight);
    this.scene.add(this.sunLight.target);

    const blueAccent = new THREE.PointLight(0x38bdf8, 30, 48, 1.5);
    blueAccent.position.set(16, 8, 16);
    this.scene.add(blueAccent);

    const redAccent = new THREE.PointLight(0xf43f5e, 30, 48, 1.5);
    redAccent.position.set(134, 8, 134);
    this.scene.add(redAccent);

    this.composer = new EffectComposer(this.renderer);
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.bloomPass = new UnrealBloomPass(new THREE.Vector2(width, height), 0.45, 0.4, 1.05);
    this.composer.addPass(this.bloomPass);
    this.composer.addPass(new OutputPass());

    this.map = buildRiftMap();
    this.scene.add(this.map.root);

    this.fog = new FogOfWarOverlay();
    this.scene.add(this.fog.mesh);

    this.vfx = new VfxManager();
    this.scene.add(this.vfx.root);

    this.overhead = new OverheadBarsLayer(container);

    this.playerRig = buildStylizedChampionMesh(
      this.currentChamp.visual.primaryColor,
      this.currentChamp.visual.emissiveColor,
      0x38bdf8,
      this.currentChamp.visual.scale,
      this.currentChamp.visual.modelPreset,
      this.currentChamp.slug,
    );
    this.playerRig.root.position.copy(this.playerPos);
    this.scene.add(this.playerRig.root);

    // Local practice targets (hidden automatically when connected to authoritative Colyseus match)
    this.spawnPracticeEnemy('enemy_champ_1', 'Vexis (Dummy)', 'CHAMPION', 78, 78, 1400, 55, 45, '#e11d48', 1.02);
    this.spawnPracticeEnemy('enemy_minion_1', 'Red Melee', 'MINION', 73, 76, 480, 20, 15, '#fb7185', 0.65);
    this.spawnPracticeEnemy('enemy_minion_2', 'Red Caster', 'MINION', 76, 73, 340, 15, 15, '#f43f5e', 0.6);

    this.applyGraphicsPreset(useGameStore.getState().graphicsPreset);
    window.addEventListener('resize', this.handleResize);
    this.lastFrameMs = performance.now();
    this.rafId = requestAnimationFrame(this.loop);

    // Connect asynchronously to authoritative Colyseus server + load live DB GameConfig
    void this.connectToServer();
  }

  private async connectToServer() {
    try {
      const cfgRes = await fetch('/api/config');
      if (cfgRes.ok) {
        const cfg = (await cfgRes.json()) as GameConfigSnapshot;
        if (this.disposed) return;
        this.gameConfig = cfg;
        useGameStore.getState().setGameConfig(cfg);
        useGameStore.getState().syncHud({
          configVersion: cfg.version,
          availableChampions: cfg.champions.map((c) => ({
            slug: c.slug,
            name: c.name,
            title: c.title,
            role: c.role,
            color: c.visual.emissiveColor,
          })),
        });
        this.applyChampionConfigLocal(this.matchJoin?.championSlug ?? 'kaelen');
      }

      const client = new ColyseusClient(getWsEndpoint());
      const joinOpts = {
        userId: this.matchJoin?.userId,
        name: this.matchJoin?.name,
        championSlug: this.matchJoin?.championSlug ?? this.currentChamp.slug,
        team: this.matchJoin?.team,
        spell1: this.matchJoin?.spell1,
        spell2: this.matchJoin?.spell2,
      };
      const room = this.matchJoin?.matchRoomId
        ? await client.joinById(this.matchJoin.matchRoomId, joinOpts)
        : await client.joinOrCreate('match', joinOpts);
      if (this.disposed) {
        await room.leave();
        return;
      }

      this.room = room;
      this.serverConnected = true;
      useGameStore.getState().syncHud({ connected: true });
      useGameStore.getState().showPing('🟢 Đã kết nối Authoritative Server (30Hz)');

      room.onMessage('chat_message', (msg: { from: string; team?: string; channel: 'TEAM' | 'ALL'; text: string }) => {
        useAppStore.getState().pushInGameChat(msg);
      });

      // Hide offline dummies while online
      for (const e of this.enemies) e.group.visible = false;

      room.onMessage('combat_event', (ev: { kind: string; amount?: number; damageType?: string; x: number; z: number; ccType?: string }) => {
        const pos = new THREE.Vector3(ev.x, getRiftElevation(ev.x, ev.z) + 1.5, ev.z);
        if (ev.kind === 'DAMAGE' && ev.amount) {
          const k = ev.damageType === 'MAGIC' ? 'MAGIC' : ev.damageType === 'TRUE' ? 'TRUE' : 'PHYSICAL';
          this.emitFloatingText(pos, `${ev.amount}`, k);
          this.vfx.spawnBurst(pos, k === 'MAGIC' ? 0x38bdf8 : 0xf97316, 8, 4, 0.35);
          if (Math.hypot(ev.x - this.playerPos.x, ev.z - this.playerPos.z) < 28) sfx.play('attack');
        } else if (ev.kind === 'HEAL' && ev.amount) {
          this.emitFloatingText(pos, `+${ev.amount}`, 'HEAL');
          this.vfx.spawnBurst(pos, 0x4ade80, 12, 4, 0.45);
          sfx.play('heal');
        } else if (ev.kind === 'SHIELD' && ev.amount) {
          this.emitFloatingText(pos, `+${ev.amount} Shield`, 'SHIELD');
          sfx.play('shield');
        } else if (ev.kind === 'CC' && ev.ccType) {
          this.emitFloatingText(pos, ev.ccType, 'TRUE');
        } else if (ev.kind === 'KILL') {
          this.vfx.spawnBurst(pos, 0xef4444, 30, 7, 0.65);
          sfx.play('kill');
        } else if (ev.kind === 'DASH') {
          this.vfx.spawnBurst(pos, 0x818cf8, 18, 5, 0.4);
          sfx.play('cast_dash');
        } else if (ev.kind === 'LEVEL_UP' && ev.amount) {
          this.emitFloatingText(pos, `LEVEL ${ev.amount}!`, 'TRUE');
          this.vfx.spawnBurst(pos, 0xfde047, 28, 6.5, 0.7);
          sfx.play('level_up');
        }
      });

      room.onMessage('announcer_event', (ev: AnnouncerEventPayload) => {
        if (!ev?.headline) return;
        useGameStore.getState().pushAnnouncerEvent(ev);
        if (ev.category === 'KILL' || ev.category === 'MULTI' || ev.category === 'SHUTDOWN' || ev.category === 'ACE') {
          sfx.play('kill');
        } else if (ev.category === 'STRUCTURE' || ev.category === 'OBJECTIVE') {
          sfx.play('level_up');
        } else {
          sfx.play('ping');
        }
      });

      room.onMessage('announcement', (data: { text: string }) => {
        if (!data?.text) return;
        if (this.announcementTimer !== null) window.clearTimeout(this.announcementTimer);
        useGameStore.getState().syncHud({ announcement: data.text });
        this.announcementTimer = window.setTimeout(() => {
          useGameStore.getState().syncHud({ announcement: null });
        }, 4200);
      });

      room.onMessage('shop_notice', (data: { ok: boolean; message: string }) => {
        if (data?.message) useGameStore.getState().showPing(data.message);
      });

      room.onLeave(() => {
        this.serverConnected = false;
        this.room = null;
        useGameStore.getState().syncHud({ connected: false });
      });
    } catch {
      // Server offline: stay cleanly in local sandbox mode
      this.serverConnected = false;
    }
  }

  switchChampion(slug: string) {
    this.applyChampionConfigLocal(slug);
    if (this.serverConnected && this.room) {
      this.room.send('switch_champion', { slug });
    }
  }

  private applyChampionConfigLocal(slug: string) {
    const found = this.gameConfig?.champions.find((c) => c.slug === slug);
    if (!found) return;
    this.currentChamp = found;
    const nextSkills: Partial<Record<ActiveSkillSlot, SkillConfig>> = {};
    for (const slot of ['Q', 'W', 'E', 'R'] as const) {
      const sk = found.skills.find((s) => s.slot === slot);
      if (sk) nextSkills[slot] = sk;
    }
    this.currentSkills = { ...SAMPLE_SKILLS, ...nextSkills };

    // Rebuild player 3D rig with new champion preset & colors
    this.scene.remove(this.playerRig.root);
    this.playerRig = buildStylizedChampionMesh(
      found.visual.primaryColor,
      found.visual.emissiveColor,
      0x38bdf8,
      found.visual.scale,
      found.visual.modelPreset,
      found.slug,
    );
    this.playerRig.root.position.copy(this.playerPos);
    this.scene.add(this.playerRig.root);

    const skillsUi = {} as Record<ActiveSkillSlot, ActiveSkillUi>;
    for (const slot of ['Q', 'W', 'E', 'R'] as const) {
      const s = this.currentSkills[slot];
      skillsUi[slot] = {
        slot,
        name: s.name,
        description: s.description,
        color: s.vfx.primaryColor,
        cost: s.costs[0] ?? 0,
        maxRank: s.maxRank,
      };
    }
    const passive = found.skills.find((s) => s.slot === 'PASSIVE');
    useGameStore.getState().syncHud({
      championSlug: found.slug,
      championName: found.name,
      championTitle: found.title,
      championRole: found.role,
      resourceType: found.resourceType,
      passiveName: passive?.name ?? 'Nội Tại',
      passiveDescription: passive?.description ?? '',
      skillsUi,
    });
  }

  private spawnPracticeEnemy(
    id: string,
    name: string,
    kind: 'CHAMPION' | 'MINION',
    x: number,
    z: number,
    maxHp: number,
    armor: number,
    mr: number,
    color: string,
    scale: number,
  ) {
    const rig = buildStylizedChampionMesh(
      color,
      '#fda4af',
      0xf43f5e,
      scale,
      kind === 'CHAMPION' ? 'BLADE_ASSASSIN' : 'BRUISER',
      kind === 'CHAMPION' ? 'nyx' : 'minion_melee_red',
    );
    rig.root.position.set(x, getRiftElevation(x, z), z);
    rig.root.rotation.y = -Math.PI * 0.75;

    const barBg = new THREE.Mesh(
      new THREE.PlaneGeometry(2.2, 0.28),
      new THREE.MeshBasicMaterial({ color: 0x0f172a, side: THREE.DoubleSide }),
    );
    barBg.position.set(0, 3.4, 0);
    rig.root.add(barBg);

    const hpBarFill = new THREE.Mesh(
      new THREE.PlaneGeometry(2.1, 0.2),
      new THREE.MeshBasicMaterial({ color: kind === 'CHAMPION' ? 0xef4444 : 0xfb7185, side: THREE.DoubleSide }),
    );
    hpBarFill.position.set(0, 3.4, 0.02);
    rig.root.add(hpBarFill);

    this.scene.add(rig.root);
    this.enemies.push({
      id,
      name,
      kind,
      x,
      z,
      hp: maxHp,
      maxHp,
      armor,
      mr,
      radius: kind === 'CHAMPION' ? 1.15 : 0.85,
      color,
      respawnTimer: 0,
      group: rig.root,
      rig,
      hpBarFill,
    });
  }

  private handleResize = () => {
    const w = Math.max(1, this.container.clientWidth);
    const h = Math.max(1, this.container.clientHeight);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
    this.composer.setSize(w, h);
  };

  applyGraphicsPreset(preset: GraphicsPreset) {
    if (preset === 'LOW') {
      this.renderer.setPixelRatio(1);
      this.renderer.shadowMap.enabled = false;
      this.useBloom = false;
    } else if (preset === 'MEDIUM') {
      this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.25));
      this.renderer.shadowMap.enabled = true;
      this.useBloom = false;
    } else if (preset === 'HIGH') {
      this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
      this.renderer.shadowMap.enabled = true;
      this.useBloom = true;
      this.bloomPass.strength = 0.42;
    } else {
      this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
      this.renderer.shadowMap.enabled = true;
      this.useBloom = true;
      this.bloomPass.strength = 0.58;
    }
  }

  screenToWorld(clientX: number, clientY: number): THREE.Vector3 | null {
    const rect = this.renderer.domElement.getBoundingClientRect();
    const ndc = new THREE.Vector2(
      ((clientX - rect.left) / rect.width) * 2 - 1,
      -((clientY - rect.top) / rect.height) * 2 + 1,
    );
    this.raycaster.setFromCamera(ndc, this.camera);
    // Raycast sculpted 3-tier Terrain_Base directly so clicks on +1.5m bases & -1.2m river are pixel-accurate
    if (this.map.terrainMesh) {
      const hits = this.raycaster.intersectObject(this.map.terrainMesh, false);
      if (hits.length > 0) return hits[0].point;
    }
    const hit = new THREE.Vector3();
    return this.raycaster.ray.intersectPlane(this.groundPlane, hit) ? hit : null;
  }

  worldToScreen(pos: THREE.Vector3): { x: number; y: number } {
    const projected = pos.clone().project(this.camera);
    const rect = this.renderer.domElement.getBoundingClientRect();
    return {
      x: (projected.x * 0.5 + 0.5) * rect.width,
      y: (-projected.y * 0.5 + 0.5) * rect.height,
    };
  }

  private findEnemyNearPoint(x: number, z: number, maxDist: number): PracticeEnemy | null {
    if (this.serverConnected) return null;
    let best: PracticeEnemy | null = null;
    let bestDist = maxDist;
    for (const e of this.enemies) {
      if (e.hp <= 0) continue;
      const d = Math.hypot(e.x - x, e.z - z);
      if (d < bestDist) {
        bestDist = d;
        best = e;
      }
    }
    return best;
  }

  private findEnemyTurretNearPoint(x: number, z: number, maxDist: number): TurretVisual | null {
    const myTeam = this.getMyTeam();
    let best: TurretVisual | null = null;
    let bestDist = maxDist;
    for (const tv of this.map.turrets) {
      if (!tv.alive || tv.spec.team === myTeam) continue;
      const d = Math.hypot(tv.spec.x - x, tv.spec.z - z);
      if (d < bestDist) {
        bestDist = d;
        best = tv;
      }
    }
    return best;
  }

  private getMyTeam(): 'BLUE' | 'RED' {
    if (this.serverConnected && this.room) {
      const me = this.room.state?.players?.get(this.room.sessionId);
      if (me?.team === 'RED') return 'RED';
    }
    return 'BLUE';
  }

  issueMoveToWorld(x: number, z: number) {
    if (!this.playerAlive) return;
    this.cancelRecall();
    const clampedX = Math.max(2, Math.min(MAP_DATA.size - 2, x));
    const clampedZ = Math.max(2, Math.min(MAP_DATA.size - 2, z));
    this.vfx.spawnMoveMarker(clampedX, clampedZ, 0x38bdf8);
    if (this.serverConnected && this.room) {
      this.room.send('move', { x: clampedX, z: clampedZ });
      return;
    }
    this.autoAttackTargetId = null;
    this.autoAttackTurretId = null;
    this.localPath = findPath(this.playerPos.x, this.playerPos.z, clampedX, clampedZ);
    this.moveTarget = this.localPath[0]
      ? new THREE.Vector3(this.localPath[0].x, getRiftElevation(this.localPath[0].x, this.localPath[0].z), this.localPath[0].z)
      : null;
  }

  issueMoveOrAttack(clientX: number, clientY: number, attackMove = false) {
    if (!this.playerAlive) return;
    const world = this.screenToWorld(clientX, clientY);
    if (!world) return;
    this.cancelRecall();

    // 1. Check enemy remote players, minions, jungle monsters, inhibitors & nexus (online)
    if (this.serverConnected && this.room) {
      const myTeam = this.getMyTeam();
      let clickedId: string | null = null;
      let bestDist = attackMove ? 9.5 : 2.6;

      this.room.state?.players?.forEach((p: any, id: string) => {
        if (id === this.room?.sessionId || !p.alive || p.team === myTeam) return;
        const d = Math.hypot(p.x - world.x, p.z - world.z);
        if (d < bestDist) {
          bestDist = d;
          clickedId = id;
        }
      });
      this.room.state?.minions?.forEach((m: any, id: string) => {
        if (!m.alive || m.team === myTeam) return;
        const d = Math.hypot(m.x - world.x, m.z - world.z);
        if (d < bestDist) {
          bestDist = d;
          clickedId = id;
        }
      });
      this.room.state?.monsters?.forEach((mon: any, id: string) => {
        if (!mon.alive) return;
        const d = Math.hypot(mon.x - world.x, mon.z - world.z);
        if (d < bestDist + 1.0) {
          bestDist = d;
          clickedId = id;
        }
      });
      this.room.state?.inhibitors?.forEach((inh: any, id: string) => {
        if (!inh.alive || inh.team === myTeam) return;
        const d = Math.hypot(inh.x - world.x, inh.z - world.z);
        if (d < 3.4) clickedId = id;
      });
      this.room.state?.nexuses?.forEach((nx: any, id: string) => {
        if (!nx.alive || nx.team === myTeam) return;
        const d = Math.hypot(nx.x - world.x, nx.z - world.z);
        if (d < 4.5) clickedId = id;
      });

      if (clickedId) {
        this.room.send('attack_target', { targetId: clickedId });
        this.playerRig.animator?.trigger('Attack');
        this.vfx.spawnMoveMarker(world.x, world.z, 0xef4444);
        return;
      }
    }

    // 2. Check offline practice enemies
    const clickedEnemy = this.findEnemyNearPoint(world.x, world.z, attackMove ? 8.5 : 2.1);
    if (clickedEnemy) {
      this.autoAttackTargetId = clickedEnemy.id;
      this.autoAttackTurretId = null;
      this.moveTarget = null;
      this.vfx.spawnMoveMarker(clickedEnemy.x, clickedEnemy.z, 0xef4444);
      return;
    }

    // 3. Check enemy Turrets (FIX: turrets are now targetable & destructible!)
    const clickedTurret = this.findEnemyTurretNearPoint(world.x, world.z, attackMove ? 9.0 : 3.2);
    if (clickedTurret) {
      if (this.serverConnected && this.room) {
        this.room.send('attack_target', { targetId: clickedTurret.spec.id });
      } else {
        this.autoAttackTurretId = clickedTurret.spec.id;
        this.autoAttackTargetId = null;
        this.moveTarget = null;
      }
      this.vfx.spawnMoveMarker(clickedTurret.spec.x, clickedTurret.spec.z, 0xef4444);
      return;
    }

    // 4. Move to point (A* pathfinding in both online server & local sandbox!)
    this.autoAttackTargetId = null;
    this.autoAttackTurretId = null;
    const clamped = resolveMapCollision(world.x, world.z);
    if (this.serverConnected && this.room) {
      this.room.send('move', { x: clamped.x, z: clamped.z });
    } else {
      this.localPath = findPath(this.playerPos.x, this.playerPos.z, clamped.x, clamped.z, 0.85);
      const first = this.localPath[0];
      this.moveTarget = first ? new THREE.Vector3(first.x, 0, first.z) : null;
    }
    this.vfx.spawnMoveMarker(clamped.x, clamped.z, attackMove ? 0xef4444 : 0x4ade80);
  }

  issueStop() {
    this.moveTarget = null;
    this.localPath = [];
    this.autoAttackTargetId = null;
    this.autoAttackTurretId = null;
    this.cancelRecall();
    if (this.serverConnected && this.room) this.room.send('stop');
  }

  setJoystickInput(dx: number, dz: number) {
    if (!this.playerAlive) return;
    if (Math.hypot(dx, dz) > 0.05) {
      this.cancelRecall();
      this.moveTarget = null;
      const angle = Math.PI / 4;
      const cos = Math.cos(angle);
      const sin = Math.sin(angle);
      const worldX = -dx * sin - dz * cos;
      const worldZ = dx * cos - dz * sin;
      this.joystickVec.set(worldX, worldZ);
      if (this.serverConnected && this.room) this.room.send('joystick', { dx: worldX, dz: worldZ });
    } else {
      this.joystickVec.set(0, 0);
      if (this.serverConnected && this.room) this.room.send('joystick', { dx: 0, dz: 0 });
    }
  }

  setEdgePan(vx: number, vz: number) {
    this.edgePanVec.set(vx, vz);
  }

  setSpaceRecenter(held: boolean) {
    this.spaceRecenter = held;
    if (held) this.recenterCamera();
  }

  recenterCamera() {
    this.cameraTarget.set(this.playerPos.x, 0, this.playerPos.z);
  }

  panCameraToWorld(x: number, z: number) {
    const S = MAP_DATA.size;
    this.cameraTarget.set(Math.max(8, Math.min(S - 8, x)), 0, Math.max(8, Math.min(S - 8, z)));
  }

  lockTarget(enemyId: string | null) {
    this.lockedTargetId = enemyId;
    useGameStore.getState().syncHud({ lockedTargetId: enemyId });
  }

  mobileAttack(priority: TargetPriority) {
    if (!this.playerAlive) return;
    this.cancelRecall();
    if (priority === 'TURRET') {
      const nearestTurret = this.findEnemyTurretNearPoint(this.playerPos.x, this.playerPos.z, 26);
      if (nearestTurret) {
        if (this.serverConnected && this.room) {
          this.room.send('attack_target', { targetId: nearestTurret.spec.id });
        } else {
          this.autoAttackTurretId = nearestTurret.spec.id;
          this.autoAttackTargetId = null;
        }
        useGameStore.getState().showPing(`🎯 Đang đánh Trụ ${nearestTurret.spec.lane}`);
      } else {
        useGameStore.getState().showPing('Không có Trụ địch gần đây');
      }
      return;
    }

    if (this.serverConnected && this.room?.state) {
      const myTeam = this.getMyTeam();
      let bestId: string | null = null;
      let bestDist = 18;
      if (priority === 'MINION') {
        this.room.state.minions?.forEach((m: any, id: string) => {
          if (!m.alive || m.team === myTeam) return;
          const d = Math.hypot(m.x - this.playerPos.x, m.z - this.playerPos.z);
          if (d < bestDist) {
            bestDist = d;
            bestId = id;
          }
        });
      } else {
        this.room.state.players?.forEach((p: any, id: string) => {
          if (!p.alive || p.team === myTeam) return;
          const d = Math.hypot(p.x - this.playerPos.x, p.z - this.playerPos.z);
          if (d < bestDist) {
            bestDist = d;
            bestId = id;
          }
        });
        if (!bestId) {
          this.room.state.minions?.forEach((m: any, id: string) => {
            if (!m.alive || m.team === myTeam) return;
            const d = Math.hypot(m.x - this.playerPos.x, m.z - this.playerPos.z);
            if (d < bestDist) {
              bestDist = d;
              bestId = id;
            }
          });
        }
      }
      if (bestId) this.room.send('attack_target', { targetId: bestId });
      return;
    }

    const candidates = this.enemies
      .filter((e) => e.hp > 0 && (priority === 'MINION' ? e.kind === 'MINION' : true))
      .sort((a, b) => {
        if (this.lockedTargetId && a.id === this.lockedTargetId) return -1;
        if (this.lockedTargetId && b.id === this.lockedTargetId) return 1;
        if (priority === 'CHAMPION' && a.kind !== b.kind) return a.kind === 'CHAMPION' ? -1 : 1;
        return Math.hypot(a.x - this.playerPos.x, a.z - this.playerPos.z) - Math.hypot(b.x - this.playerPos.x, b.z - this.playerPos.z);
      });
    const target = candidates[0];
    if (target) {
      this.autoAttackTargetId = target.id;
      this.autoAttackTurretId = null;
      this.moveTarget = null;
    }
  }

  beginSkillAim(slot: ActiveSkillSlot) {
    if (this.skillCooldowns[slot] > 0 || !this.playerAlive) return;
    this.activeAimSlot = slot;
    useGameStore.getState().setPendingSkillSlot(slot);
    this.refreshAimIndicator();
  }

  updateAimFromScreen(clientX: number, clientY: number) {
    const world = this.screenToWorld(clientX, clientY);
    if (!world) return;
    this.aimWorldPoint.copy(world);
    if (this.activeAimSlot) this.refreshAimIndicator();
  }

  updateAimFromJoystick(slot: ActiveSkillSlot, nx: number, ny: number) {
    this.activeAimSlot = slot;
    const skill = this.currentSkills[slot];
    const angle = Math.PI / 4;
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    const wx = -nx * sin - ny * cos;
    const wz = nx * cos - ny * sin;
    const mag = Math.min(1, Math.hypot(nx, ny));
    this.aimWorldPoint.set(
      this.playerPos.x + wx * skill.range * Math.max(0.25, mag),
      0,
      this.playerPos.z + wz * skill.range * Math.max(0.25, mag),
    );
    this.refreshAimIndicator();
  }

  showAttackRangeRing(show: boolean) {
    if (!show) {
      if (!this.activeAimSlot) this.vfx.hideAimIndicator();
      return;
    }
    this.vfx.showAimIndicator({
      origin: this.playerPos,
      target: this.playerPos,
      kind: 'RANGE',
      range: this.currentChamp.attackRange,
      widthOrRadius: 1,
      color: 0xf87171,
    });
  }

  cancelAim() {
    this.activeAimSlot = null;
    useGameStore.getState().setPendingSkillSlot(null);
    this.vfx.hideAimIndicator();
  }

  private refreshAimIndicator() {
    if (!this.activeAimSlot) return;
    const skill = this.currentSkills[this.activeAimSlot];
    const kind =
      skill.archetype === 'SKILLSHOT_LINEAR' ||
      skill.archetype === 'DASH_BLINK' ||
      skill.archetype === 'CHANNEL_BEAM' ||
      skill.archetype === 'CONE_SWEEP'
        ? 'LINEAR'
        : 'AOE';
    this.vfx.showAimIndicator({
      origin: this.playerPos,
      target: this.aimWorldPoint,
      kind,
      range: Math.max(2, skill.range),
      widthOrRadius: kind === 'LINEAR' ? Math.max(1.2, skill.width || 1.6) : Math.max(2.2, skill.radius || 3.2),
      color: Number.parseInt(skill.vfx.primaryColor.slice(1), 16),
    });
  }

  castSkill(slot: ActiveSkillSlot, targetPoint?: THREE.Vector3) {
    if (!this.playerAlive) return;
    const skill = this.currentSkills[slot];
    const aim = targetPoint ? targetPoint.clone() : this.aimWorldPoint.clone();

    if (this.serverConnected && this.room) {
      this.room.send('cast_skill', {
        slot,
        targetX: aim.x,
        targetZ: aim.z,
        targetId: this.lockedTargetId ?? undefined,
      });
      this.playerRig.animator?.trigger('Cast');
      sfx.play(sfxForArchetype(skill.archetype));
      this.cancelAim();
      return;
    }

    // Local sandbox fallback execution
    const rankIdx = Math.max(0, Math.min(skill.cooldowns.length - 1, this.skillRanks[slot] - 1));
    const cost = skill.costs[rankIdx] ?? 0;
    if (this.skillCooldowns[slot] > 0 || this.mana < cost) {
      this.cancelAim();
      return;
    }

    this.cancelRecall();
    this.mana = Math.max(0, this.mana - cost);
    this.skillCooldowns[slot] = skill.cooldowns[rankIdx];

    const dx = aim.x - this.playerPos.x;
    const dz = aim.z - this.playerPos.z;
    const dist = Math.hypot(dx, dz) || 1;
    const dir = new THREE.Vector3(dx / dist, 0, dz / dist);
    this.playerFacing = Math.atan2(dir.x, dir.z);
    this.attackAnimTimer = 0.25;
    this.playerRig.animator?.trigger('Cast');
    sfx.play(sfxForArchetype(skill.archetype));
    const colorHex = Number.parseInt(skill.vfx.primaryColor.slice(1), 16);

    if (skill.archetype === 'SKILLSHOT_LINEAR') {
      this.vfx.spawnProjectile({
        origin: new THREE.Vector3(this.playerPos.x, 1.35, this.playerPos.z),
        dir,
        speed: skill.projectileSpeed || 26,
        range: skill.range,
        radius: Math.max(0.8, skill.width * 0.65),
        color: colorHex,
      });
    } else if (skill.archetype === 'DASH_BLINK') {
      const dashDist = Math.min(dist, skill.range);
      this.vfx.spawnBurst(new THREE.Vector3(this.playerPos.x, this.playerPos.y + 1.1, this.playerPos.z), colorHex, 18, 5, 0.4);
      const isBlink = /blink|biến|dịch chuyển|ảnh/i.test(`${skill.name} ${skill.vfx.sfxKey}`);
      const dest = isBlink
        ? findSafeBlinkPoint(this.playerPos.x + dir.x * dashDist, this.playerPos.z + dir.z * dashDist, 0.85)
        : slideMove(this.playerPos.x, this.playerPos.z, this.playerPos.x + dir.x * dashDist, this.playerPos.z + dir.z * dashDist, 0.85);
      this.playerPos.set(dest.x, getRiftElevation(dest.x, dest.z), dest.z);
      this.moveTarget = null;
      this.localPath = [];
      this.shield = 160;
      this.shieldTimer = 3.5;
      this.vfx.spawnBurst(new THREE.Vector3(dest.x, 1.1, dest.z), colorHex, 20, 6, 0.45);
      this.emitFloatingText(this.playerPos, '+160 Shield', 'SHIELD');
    } else if (skill.archetype === 'SKILLSHOT_AOE' || skill.archetype === 'SUMMON_ZONE') {
      const clampedDist = Math.min(dist, skill.range);
      const cx = this.playerPos.x + dir.x * clampedDist;
      const cz = this.playerPos.z + dir.z * clampedDist;
      this.vfx.spawnZone({
        center: new THREE.Vector3(cx, 0, cz),
        radius: Math.max(2.5, skill.radius),
        duration: skill.archetype === 'SUMMON_ZONE' ? 2.8 : 0.45,
        pulseInterval: skill.archetype === 'SUMMON_ZONE' ? 0.65 : 1.0,
        color: colorHex,
        onPulse: (center, rad) => this.applySkillDamageInRadius(slot, center, rad),
      });
    } else {
      // SELF_BUFF / CONE_SWEEP / CHANNEL_BEAM / TARGETED_UNIT local preview
      this.vfx.spawnBurst(new THREE.Vector3(this.playerPos.x, 1.3, this.playerPos.z), colorHex, 20, 5, 0.45);
      this.applySkillDamageInRadius(slot, new THREE.Vector3(this.playerPos.x + dir.x * 4, 0, this.playerPos.z + dir.z * 4), 4.5);
    }

    this.cancelAim();
  }

  castSummoner(index: 0 | 1) {
    if (!this.playerAlive) return;
    if (this.serverConnected && this.room) {
      this.room.send('cast_summoner', { index, targetX: this.aimWorldPoint.x, targetZ: this.aimWorldPoint.z });
      return;
    }
    if (this.summonerCooldowns[index] > 0) return;
    this.cancelRecall();
    if (index === 0) {
      this.summonerCooldowns[0] = 18;
      sfx.play('cast_dash');
      const dx = this.aimWorldPoint.x - this.playerPos.x;
      const dz = this.aimWorldPoint.z - this.playerPos.z;
      const dist = Math.hypot(dx, dz);
      const nx = dist > 0.2 ? dx / dist : Math.sin(this.playerFacing);
      const nz = dist > 0.2 ? dz / dist : Math.cos(this.playerFacing);
      this.vfx.spawnBurst(new THREE.Vector3(this.playerPos.x, 1.2, this.playerPos.z), 0xfef08a, 24, 6, 0.45);
      const dest = findSafeBlinkPoint(this.playerPos.x + nx * 6.5, this.playerPos.z + nz * 6.5, 0.85);
      this.playerPos.set(dest.x, getRiftElevation(dest.x, dest.z), dest.z);
      this.moveTarget = null;
      this.localPath = [];
      this.vfx.spawnBurst(new THREE.Vector3(dest.x, 1.2, dest.z), 0xfef08a, 24, 6, 0.45);
    } else {
      this.summonerCooldowns[1] = 24;
      sfx.play('heal');
      this.hp = Math.min(this.maxHp, this.hp + 220);
      this.moveSpeedBuffTimer = 2.5;
      this.vfx.spawnBurst(new THREE.Vector3(this.playerPos.x, 1.2, this.playerPos.z), 0x4ade80, 22, 4.5, 0.55);
      this.emitFloatingText(this.playerPos, '+220', 'HEAL');
    }
  }

  startRecall() {
    if (!this.playerAlive) return;
    sfx.play('recall');
    if (this.serverConnected && this.room) {
      this.room.send('recall');
      return;
    }
    if (this.isRecalling) return;
    this.moveTarget = null;
    this.autoAttackTargetId = null;
    this.autoAttackTurretId = null;
    this.isRecalling = true;
    this.recallElapsed = 0;
  }

  placeWard() {
    if (!this.playerAlive) return;
    if (this.serverConnected && this.room) {
      this.room.send('place_ward', { x: this.aimWorldPoint.x, z: this.aimWorldPoint.z });
      sfx.play('ward');
      useGameStore.getState().showPing('👁 Đã cắm Mắt tầm nhìn!');
    } else {
      useGameStore.getState().showPing('👁 Cắm Mắt hoạt động khi kết nối Server!');
    }
  }

  buyItem(itemId: string) {
    if (this.serverConnected && this.room) {
      this.room.send('buy_item', { itemId });
      sfx.play('buy');
    } else {
      useGameStore.getState().showPing('Hãy chạy Server để mua trang bị từ Database!');
    }
  }

  sellItem(slotIndex: number) {
    if (this.serverConnected && this.room) {
      this.room.send('sell_item', { slotIndex });
    }
  }

  useItem(slotIndex: number) {
    if (this.serverConnected && this.room) {
      this.room.send('use_item', { slotIndex });
    }
  }

  sendChat(channel: 'TEAM' | 'ALL', text: string) {
    const clean = text.trim();
    if (!clean) return;
    if (this.serverConnected && this.room) {
      this.room.send('chat_message', { channel, text: clean });
    } else {
      useAppStore.getState().pushInGameChat({ from: this.matchJoin?.name ?? 'You', team: 'BLUE', channel, text: clean });
    }
  }

  cancelRecall() {
    this.isRecalling = false;
    this.recallElapsed = 0;
  }

  levelUpSkill(slot: ActiveSkillSlot) {
    if (this.serverConnected && this.room) {
      this.room.send('level_up', { slot });
      return;
    }
    if (this.skillPoints <= 0) return;
    const maxR = this.currentSkills[slot].maxRank;
    if (this.skillRanks[slot] >= maxR) return;
    this.skillRanks[slot] += 1;
    this.skillPoints -= 1;
    this.vfx.spawnBurst(new THREE.Vector3(this.playerPos.x, 1.5, this.playerPos.z), 0xfbbf24, 16, 4.5, 0.5);
  }

  private applySkillDamageInRadius(slot: ActiveSkillSlot, center: THREE.Vector3, radius: number) {
    const skill = this.currentSkills[slot];
    const dmgEffect = skill.effects.find((ef) => ef.type === 'DAMAGE');
    if (!dmgEffect || dmgEffect.type !== 'DAMAGE') return;
    const rankIdx = Math.max(0, Math.min(dmgEffect.baseByRank.length - 1, this.skillRanks[slot] - 1));
    const baseDamage = dmgEffect.baseByRank[rankIdx];

    for (const enemy of this.enemies) {
      if (enemy.hp <= 0) continue;
      if (Math.hypot(enemy.x - center.x, enemy.z - center.z) <= radius + enemy.radius) {
        const raw = computeRawDamage({
          baseDamage,
          scaling: dmgEffect.scaling,
          casterAd: 82,
          casterAp: 65,
          casterMaxHp: this.maxHp,
          targetMaxHp: enemy.maxHp,
          targetCurrentHp: enemy.hp,
        });
        const finalDmg = Math.round(computeMitigatedDamage(raw, dmgEffect.damageType, enemy.armor, enemy.mr));
        this.damageEnemy(enemy, finalDmg, dmgEffect.damageType);
      }
    }

    // Also allow AoE skills to damage Enemy Turrets!
    for (const tv of this.map.turrets) {
      if (!tv.alive || tv.spec.team !== 'RED') continue;
      if (Math.hypot(tv.spec.x - center.x, tv.spec.z - center.z) <= radius + 1.8) {
        const raw = computeRawDamage({
          baseDamage: baseDamage * 0.75,
          scaling: dmgEffect.scaling,
          casterAd: 82,
          casterAp: 65,
          casterMaxHp: this.maxHp,
          targetMaxHp: tv.maxHp,
          targetCurrentHp: tv.hp,
        });
        const finalDmg = Math.round(computeMitigatedDamage(raw, dmgEffect.damageType, tv.armor, tv.armor));
        this.damageLocalTurret(tv, finalDmg, dmgEffect.damageType);
      }
    }
  }

  private damageLocalTurret(tv: TurretVisual, amount: number, kind: 'PHYSICAL' | 'MAGIC' | 'TRUE' | 'CRIT') {
    if (!tv.alive) return;
    tv.hp = Math.max(0, tv.hp - amount);
    this.emitFloatingText(new THREE.Vector3(tv.spec.x, 4.5, tv.spec.z), `${amount}`, kind);
    this.vfx.spawnBurst(new THREE.Vector3(tv.spec.x, 3.8, tv.spec.z), 0xf97316, 10, 4.5, 0.35);
    if (tv.hp <= 0) {
      tv.alive = false;
      tv.targetPos = null;
      this.gold += 250;
      this.vfx.spawnBurst(new THREE.Vector3(tv.spec.x, 3.5, tv.spec.z), 0xef4444, 38, 8, 0.8);
      this.emitFloatingText(new THREE.Vector3(tv.spec.x, 5.5, tv.spec.z), '+250g TRỤ SẬP!', 'TRUE');
      useGameStore.getState().showPing(`💥 Đã phá hủy Trụ ${tv.spec.lane} Đỏ (+250g)!`);
    }
  }

  private damageLocalPlayer(amount: number) {
    if (!this.playerAlive) return;
    let rem = amount;
    if (this.shield > 0) {
      const abs = Math.min(this.shield, rem);
      this.shield -= abs;
      rem -= abs;
    }
    this.hp = Math.max(0, this.hp - rem);
    this.emitFloatingText(this.playerPos, `-${amount}`, 'CRIT');
    this.vfx.spawnBurst(new THREE.Vector3(this.playerPos.x, 1.4, this.playerPos.z), 0xef4444, 12, 4.5, 0.35);
    if (this.hp <= 0) {
      this.playerAlive = false;
      this.deaths += 1;
      this.respawnTimer = 6.0;
      this.moveTarget = null;
      this.autoAttackTargetId = null;
      this.autoAttackTurretId = null;
      this.playerRig.root.visible = false;
      this.vfx.spawnBurst(new THREE.Vector3(this.playerPos.x, 1.4, this.playerPos.z), 0xef4444, 30, 6.5, 0.7);
      useGameStore.getState().showPing('💀 Bạn đã bị Trụ hạ gục! Hồi sinh sau 6s...');
    }
  }

  private damageEnemy(enemy: PracticeEnemy, amount: number, kind: 'PHYSICAL' | 'MAGIC' | 'TRUE' | 'CRIT') {
    enemy.hp = Math.max(0, enemy.hp - amount);
    enemy.hpBarFill.scale.x = Math.max(0.001, enemy.hp / enemy.maxHp);
    this.emitFloatingText(new THREE.Vector3(enemy.x, 2.5, enemy.z), `${amount}`, kind);

    if (enemy.hp <= 0) {
      enemy.group.visible = false;
      enemy.respawnTimer = 6.0;
      this.vfx.spawnBurst(new THREE.Vector3(enemy.x, 1.2, enemy.z), 0xf43f5e, 26, 6, 0.55);
      if (enemy.kind === 'CHAMPION') {
        this.kills += 1;
        this.gold += 300;
        this.grantXp(360);
      } else {
        this.cs += 1;
        this.gold += 21;
        this.grantXp(120);
      }
    }
  }

  private grantXp(amount: number) {
    this.xp += amount;
    if (this.xp >= this.xpToNext && this.level < GAME_CONSTANTS.MAX_LEVEL) {
      this.xp -= this.xpToNext;
      this.level += 1;
      this.xpToNext = Math.round(this.xpToNext * 1.2);
      this.skillPoints += 1;
      this.maxHp += this.currentChamp.hpPerLevel;
      this.hp = Math.min(this.maxHp, this.hp + this.currentChamp.hpPerLevel);
      this.vfx.spawnBurst(new THREE.Vector3(this.playerPos.x, 1.2, this.playerPos.z), 0xfde047, 32, 6.5, 0.7);
      this.emitFloatingText(this.playerPos, `LEVEL ${this.level}!`, 'TRUE');
    }
  }

  private emitFloatingText(worldPos: THREE.Vector3, text: string, kind: 'PHYSICAL' | 'MAGIC' | 'TRUE' | 'CRIT' | 'HEAL' | 'SHIELD') {
    const pt = this.worldToScreen(new THREE.Vector3(worldPos.x, worldPos.y + 2.3, worldPos.z));
    useGameStore.getState().pushFloatingText({
      text,
      x: pt.x + (Math.random() - 0.5) * 26,
      y: pt.y,
      kind,
    });
  }

  private loop = (now: number) => {
    this.rafId = requestAnimationFrame(this.loop);
    const dt = Math.min(0.05, (now - this.lastFrameMs) / 1000);
    this.lastFrameMs = now;
    this.elapsed += dt;

    this.fpsFrames += 1;
    this.fpsAccum += dt;
    if (this.fpsAccum >= 0.5) {
      this.currentFps = Math.round(this.fpsFrames / this.fpsAccum);
      this.fpsFrames = 0;
      this.fpsAccum = 0;
    }

    if (this.serverConnected && this.room) {
      this.stepOnlineSync(dt);
    } else {
      this.stepLocalSandbox(dt);
    }

    this.updateCameraAndLights(dt);
    this.renderFrame();
  };

  /** Syncs authoritative Colyseus 30Hz state into 60FPS interpolated Three.js entities. */
  private stepOnlineSync(dt: number) {
    const state = this.room?.state;
    if (!state) return;

    const myId = this.room!.sessionId;
    const seenRemote = new Set<string>();

    state.players?.forEach((p: any, id: string) => {
      if (id === myId) {
        const prevX = this.playerPos.x;
        const prevZ = this.playerPos.z;
        this.playerPos.x = THREE.MathUtils.lerp(this.playerPos.x, p.x, Math.min(1, dt * 18));
        this.playerPos.z = THREE.MathUtils.lerp(this.playerPos.z, p.z, Math.min(1, dt * 18));
        this.playerPos.y = getRiftElevation(this.playerPos.x, this.playerPos.z);
        this.playerFacing = p.facing;
        this.playerAlive = p.alive;
        this.respawnTimer = p.respawnTimer;
        this.playerRig.root.visible = p.alive;
        this.playerRig.shieldSphere.visible = p.shield > 0;
        const moving = Math.hypot(this.playerPos.x - prevX, this.playerPos.z - prevZ) > 0.015;
        this.animateRig(this.playerRig, moving, this.elapsed, dt);
        this.vfx.setRecallVisual(p.recallProgress > 0, this.playerPos.x, this.playerPos.z, this.elapsed);

        this.hp = p.hp;
        this.maxHp = p.maxHp;
        this.shield = p.shield;
        this.mana = Math.round(p.mana);
        this.maxMana = p.maxMana;
        this.level = p.level;
        this.skillPoints = p.skillPoints;
        this.gold = Math.floor(p.gold);
        this.kills = p.kills;
        this.deaths = p.deaths;
        this.assists = p.assists ?? 0;
        this.cs = p.cs;
        this.ad = Math.round(p.ad ?? this.ad);
        this.ap = Math.round(p.ap ?? this.ap);
        this.armor = Math.round(p.armor ?? this.armor);
        this.mr = Math.round(p.mr ?? this.mr);
        this.attackSpeed = Number((p.attackSpeed ?? this.attackSpeed).toFixed(2));
        this.critChance = p.critChance ?? 0;
        this.abilityHaste = Math.round(p.abilityHaste ?? 0);
        this.moveSpeed = Math.round(p.moveSpeed ?? this.moveSpeed);
        this.blueKills = state.blueKills ?? 0;
        this.redKills = state.redKills ?? 0;
        this.skillRanks = { Q: p.rankQ, W: p.rankW, E: p.rankE, R: p.rankR };
        this.skillCooldowns = { Q: p.cdQ, W: p.cdW, E: p.cdE, R: p.cdR };
        this.summonerCooldowns = [p.cdD, p.cdF];
        if (p.spell1 && p.spell2) {
          this.summonerSpells = [p.spell1 as SummonerSpellId, p.spell2 as SummonerSpellId];
        }
        this.wardCd = p.wardCd ?? 0;
        this.blueBuffTimer = p.blueBuffTimer ?? 0;
        this.redBuffTimer = p.redBuffTimer ?? 0;
        this.baronBuffTimer = p.baronBuffTimer ?? 0;
        this.xp = p.xp ?? 0;
        this.xpToNext = p.xpToNext ?? 280;
        if (typeof p.itemsJson === 'string') {
          try {
            this.ownedItemIds = JSON.parse(p.itemsJson);
          } catch {
            // keep previous
          }
        }
      } else {
        seenRemote.add(id);
        let entry = this.remoteRigs.get(id);
        if (!entry || entry.slug !== p.championSlug) {
          if (entry) this.scene.remove(entry.rig.root);
          const cfg = this.gameConfig?.champions.find((c) => c.slug === p.championSlug) ?? SAMPLE_CHAMPION;
          const rig = buildStylizedChampionMesh(
            cfg.visual.primaryColor,
            cfg.visual.emissiveColor,
            p.team === 'BLUE' ? 0x38bdf8 : 0xf43f5e,
            cfg.visual.scale,
            cfg.visual.modelPreset,
            cfg.slug,
          );
          rig.root.position.set(p.x, 0, p.z);
          this.scene.add(rig.root);
          entry = { rig, slug: p.championSlug, targetX: p.x, targetZ: p.z, targetFacing: p.facing };
          this.remoteRigs.set(id, entry);
        }
        const prevX = entry.rig.root.position.x;
        const prevZ = entry.rig.root.position.z;
        entry.rig.root.position.x = THREE.MathUtils.lerp(prevX, p.x, Math.min(1, dt * 16));
        entry.rig.root.position.z = THREE.MathUtils.lerp(prevZ, p.z, Math.min(1, dt * 16));
        entry.rig.root.position.y = getRiftElevation(entry.rig.root.position.x, entry.rig.root.position.z);
        entry.rig.root.rotation.y = p.facing;
        entry.rig.root.visible = p.alive;
        entry.rig.shieldSphere.visible = p.shield > 0;
        const moving = Math.hypot(entry.rig.root.position.x - prevX, entry.rig.root.position.z - prevZ) > 0.015;
        this.animateRig(entry.rig, moving, this.elapsed, dt);
      }
    });

    for (const [id, entry] of this.remoteRigs.entries()) {
      if (!seenRemote.has(id)) {
        this.scene.remove(entry.rig.root);
        this.remoteRigs.delete(id);
      }
    }

    this.blueDragons = state.blueDragons ?? 0;
    this.redDragons = state.redDragons ?? 0;
    const prevWinner = this.winnerTeam;
    this.winnerTeam = (state.winnerTeam || '') as '' | 'BLUE' | 'RED';
    if (this.winnerTeam && !prevWinner) {
      const summary: MatchParticipantSummary[] = [];
      const src = state.scoreboard?.size ? state.scoreboard : state.players;
      src?.forEach((pl: any, pid: string) => {
        summary.push({
          id: pid,
          name: pl.name,
          team: pl.team,
          championSlug: pl.championSlug,
          isBot: Boolean(pl.isBot),
          kills: pl.kills ?? 0,
          deaths: pl.deaths ?? 0,
          assists: pl.assists ?? 0,
          cs: pl.cs ?? 0,
          gold: Math.floor(pl.gold ?? 0),
          damageDealt: Math.floor(pl.damageDealt ?? 0),
        });
      });
      useAppStore.getState().setMatchSummary(summary);
    }

    // Sync all 22 authoritative turrets (HP, alive, targeting laser onto champions or minions!)
    for (const tv of this.map.turrets) {
      const ts = state.turrets?.get(tv.spec.id);
      if (!ts) continue;
      tv.hp = ts.hp;
      tv.maxHp = ts.maxHp;
      tv.alive = ts.alive;
      if (ts.targetId) {
        const tp = state.players?.get(ts.targetId) ?? state.minions?.get(ts.targetId);
        tv.targetPos = tp ? new THREE.Vector3(tp.x, 1.5, tp.z) : null;
      } else {
        tv.targetPos = null;
      }
    }

    // Sync 6 Inhibitors & 2 Nexuses
    for (const inh of this.map.inhibitors) {
      const s = state.inhibitors?.get(inh.id);
      if (s) {
        inh.hp = s.hp;
        inh.maxHp = s.maxHp;
        inh.alive = s.alive;
      }
    }
    for (const nx of this.map.nexuses) {
      const s = state.nexuses?.get(nx.id);
      if (s) {
        nx.hp = s.hp;
        nx.maxHp = s.maxHp;
        nx.alive = s.alive;
      }
    }

    // Sync Server Minions (Fog-of-War filtered!)
    const seenMinions = new Set<string>();
    state.minions?.forEach((m: any, id: string) => {
      if (!m.alive) return;
      seenMinions.add(id);
      let entry = this.serverMinionMeshes.get(id);
      if (!entry) {
        entry = this.createMinionMesh(m.team, m.kind, m.hp ?? 450);
        entry.group.position.set(m.x, 0, m.z);
        this.scene.add(entry.group);
        this.serverMinionMeshes.set(id, entry);
      }
      const prevX = entry.group.position.x;
      const prevZ = entry.group.position.z;
      entry.group.position.x = THREE.MathUtils.lerp(prevX, m.x, Math.min(1, dt * 16));
      entry.group.position.z = THREE.MathUtils.lerp(prevZ, m.z, Math.min(1, dt * 16));
      entry.group.position.y = getRiftElevation(entry.group.position.x, entry.group.position.z);
      entry.group.rotation.y = m.facing;
      const moved = Math.hypot(entry.group.position.x - prevX, entry.group.position.z - prevZ) > 0.012;
      if (m.hp < entry.prevHp) entry.combatTimer = 1.4;
      entry.prevHp = m.hp;
      entry.combatTimer = Math.max(0, entry.combatTimer - dt);
      if (entry.animator) {
        entry.animator.setLocomotion(moved ? 'Run' : entry.combatTimer > 0 ? 'Attack' : 'Idle');
        entry.animator.update(dt);
      }
      entry.hpFill.scale.x = Math.max(0.001, m.hp / Math.max(1, m.maxHp));
      entry.hpFill.parent?.lookAt(this.camera.position);
    });
    for (const [id, entry] of this.serverMinionMeshes.entries()) {
      if (!seenMinions.has(id)) {
        this.scene.remove(entry.group);
        this.serverMinionMeshes.delete(id);
      }
    }

    // Sync Server Jungle Monsters (Blue/Red Buff, Dragon, Baron, Wolves, Raptors, Gromp, Krugs)
    const seenMonsters = new Set<string>();
    state.monsters?.forEach((mon: any, id: string) => {
      if (!mon.alive) return;
      seenMonsters.add(id);
      let entry = this.serverMonsterMeshes.get(id);
      if (!entry) {
        entry = this.createMonsterMesh(mon.kind, mon.hp ?? 1000);
        entry.group.position.set(mon.x, 0, mon.z);
        this.scene.add(entry.group);
        this.serverMonsterMeshes.set(id, entry);
      }
      const prevX = entry.group.position.x;
      const prevZ = entry.group.position.z;
      entry.group.position.x = THREE.MathUtils.lerp(prevX, mon.x, Math.min(1, dt * 14));
      entry.group.position.z = THREE.MathUtils.lerp(prevZ, mon.z, Math.min(1, dt * 14));
      entry.group.position.y = getRiftElevation(entry.group.position.x, entry.group.position.z);
      const moved = Math.hypot(entry.group.position.x - prevX, entry.group.position.z - prevZ) > 0.012;
      if (mon.hp < entry.prevHp) {
        if (entry.combatTimer <= 0) entry.animator?.trigger('Attack');
        entry.combatTimer = 1.6;
      }
      entry.prevHp = mon.hp;
      entry.combatTimer = Math.max(0, entry.combatTimer - dt);
      if (entry.animator) {
        entry.animator.setLocomotion(moved ? 'Run' : entry.combatTimer > 0 ? 'Attack' : 'Idle');
        entry.animator.update(dt);
      }
      entry.hpFill.scale.x = Math.max(0.001, mon.hp / Math.max(1, mon.maxHp));
      entry.hpFill.parent?.lookAt(this.camera.position);
    });
    for (const [id, entry] of this.serverMonsterMeshes.entries()) {
      if (!seenMonsters.has(id)) {
        this.scene.remove(entry.group);
        this.serverMonsterMeshes.delete(id);
      }
    }

    // Sync Stealth Wards
    const seenWards = new Set<string>();
    state.wards?.forEach((w: any, id: string) => {
      seenWards.add(id);
      if (!this.serverWardMeshes.has(id)) {
        const g = new THREE.Group();
        g.position.set(w.x, getRiftElevation(w.x, w.z), w.z);
        const eye = new THREE.Mesh(
          new THREE.OctahedronGeometry(0.42, 0),
          new THREE.MeshStandardMaterial({ color: 0xfacc15, emissive: 0xfacc15, emissiveIntensity: 2.0 }),
        );
        eye.position.y = 1.25;
        g.add(eye);
        const ring = new THREE.Mesh(
          new THREE.RingGeometry(GAME_CONSTANTS.VISION_WARD_RADIUS - 0.15, GAME_CONSTANTS.VISION_WARD_RADIUS, 36),
          new THREE.MeshBasicMaterial({ color: 0xfacc15, transparent: true, opacity: 0.25, side: THREE.DoubleSide }),
        );
        ring.rotation.x = -Math.PI / 2;
        ring.position.y = 0.12;
        g.add(ring);
        this.scene.add(g);
        this.serverWardMeshes.set(id, g);
      }
    });
    for (const [id, g] of this.serverWardMeshes.entries()) {
      if (!seenWards.has(id)) {
        this.scene.remove(g);
        this.serverWardMeshes.delete(id);
      }
    }

    // Sync authoritative server projectiles (including glowing crimson Turret shots!)
    const seenProj = new Set<string>();
    state.projectiles?.forEach((ps: any, id: string) => {
      seenProj.add(id);
      let mesh = this.serverProjMeshes.get(id);
      if (!mesh) {
        const col = Number.parseInt((ps.color || '#ef4444').replace('#', ''), 16);
        mesh = new THREE.Mesh(
          new THREE.SphereGeometry(ps.kind === 'TURRET' ? 0.52 : ps.radius * 0.5, 10, 10),
          new THREE.MeshStandardMaterial({ color: col, emissive: col, emissiveIntensity: 2.5, roughness: 0.1 }),
        );
        mesh.position.set(ps.x, ps.kind === 'TURRET' ? 3.2 : 1.35, ps.z);
        this.scene.add(mesh);
        this.serverProjMeshes.set(id, mesh);
      }
      mesh.position.x = THREE.MathUtils.lerp(mesh.position.x, ps.x, Math.min(1, dt * 24));
      mesh.position.z = THREE.MathUtils.lerp(mesh.position.z, ps.z, Math.min(1, dt * 24));
      if (ps.kind === 'TURRET') {
        mesh.position.y = THREE.MathUtils.lerp(mesh.position.y, 1.5, Math.min(1, dt * 5));
      }
    });
    for (const [id, mesh] of this.serverProjMeshes.entries()) {
      if (!seenProj.has(id)) {
        this.scene.remove(mesh);
        mesh.geometry.dispose();
        (mesh.material as THREE.Material).dispose();
        this.serverProjMeshes.delete(id);
      }
    }

    // Sync authoritative zones
    const seenZones = new Set<string>();
    state.zones?.forEach((zs: any, id: string) => {
      seenZones.add(id);
      let g = this.serverZoneMeshes.get(id);
      if (!g) {
        const col = Number.parseInt((zs.color || '#fbbf24').replace('#', ''), 16);
        g = new THREE.Group();
        g.position.set(zs.x, 0.16, zs.z);
        const disc = new THREE.Mesh(
          new THREE.CircleGeometry(zs.radius, 36),
          new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.25, side: THREE.DoubleSide }),
        );
        disc.rotation.x = -Math.PI / 2;
        g.add(disc);
        const ring = new THREE.Mesh(
          new THREE.RingGeometry(zs.radius - 0.24, zs.radius, 40),
          new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.85, side: THREE.DoubleSide }),
        );
        ring.rotation.x = -Math.PI / 2;
        g.add(ring);
        this.scene.add(g);
        this.serverZoneMeshes.set(id, g);
      }
      g.rotation.y += dt * 1.4;
    });
    for (const [id, g] of this.serverZoneMeshes.entries()) {
      if (!seenZones.has(id)) {
        this.scene.remove(g);
        this.serverZoneMeshes.delete(id);
      }
    }

    this.playerRig.root.position.copy(this.playerPos);
    this.playerRig.root.rotation.y = this.playerFacing;

    const inEnemyTurretRange = this.map.update(this.elapsed, dt, this.playerPos, this.camera.position);
    this.vfx.update(dt, () => false);
    this.syncHudThrottled(dt, inEnemyTurretRange);
  }

  /** Local sandbox simulation with FULL working turret firing + turret HP & destruction! */
  private stepLocalSandbox(dt: number) {
    if (!this.playerAlive) {
      this.respawnTimer = Math.max(0, this.respawnTimer - dt);
      if (this.respawnTimer <= 0) {
        const spawn = getSpawnForTeam('BLUE');
        this.playerAlive = true;
        this.hp = this.maxHp;
        this.mana = this.maxMana;
        this.playerPos.set(spawn.x, 0, spawn.z);
        this.playerRig.root.visible = true;
        this.recenterCamera();
      }
    }

    for (const s of ['Q', 'W', 'E', 'R'] as const) {
      if (this.skillCooldowns[s] > 0) this.skillCooldowns[s] = Math.max(0, this.skillCooldowns[s] - dt);
    }
    this.summonerCooldowns[0] = Math.max(0, this.summonerCooldowns[0] - dt);
    this.summonerCooldowns[1] = Math.max(0, this.summonerCooldowns[1] - dt);
    if (this.attackCooldown > 0) this.attackCooldown = Math.max(0, this.attackCooldown - dt);
    if (this.attackAnimTimer > 0) this.attackAnimTimer = Math.max(0, this.attackAnimTimer - dt);
    if (this.moveSpeedBuffTimer > 0) this.moveSpeedBuffTimer = Math.max(0, this.moveSpeedBuffTimer - dt);
    if (this.shieldTimer > 0) {
      this.shieldTimer = Math.max(0, this.shieldTimer - dt);
      if (this.shieldTimer === 0) this.shield = 0;
    }
    this.playerRig.shieldSphere.visible = this.shield > 0 && this.playerAlive;

    const fBlue = MAP_DATA.fountains.BLUE;
    const inFountain = Math.hypot(this.playerPos.x - fBlue.x, this.playerPos.z - fBlue.z) <= fBlue.radius;
    if (this.playerAlive) {
      this.hp = Math.min(this.maxHp, this.hp + (inFountain ? this.maxHp * 0.15 : 4) * dt);
      this.mana = Math.min(this.maxMana, this.mana + (inFountain ? this.maxMana * 0.2 : 12) * dt);
    }

    if (this.isRecalling && this.playerAlive) {
      this.recallElapsed += dt;
      if (this.recallElapsed >= GAME_CONSTANTS.RECALL_DURATION_SEC) {
        this.isRecalling = false;
        this.recallElapsed = 0;
        this.playerPos.set(fBlue.x + 2, 0, fBlue.z + 2);
        this.hp = this.maxHp;
        this.mana = this.maxMana;
        this.recenterCamera();
      }
    }
    this.vfx.setRecallVisual(this.isRecalling && this.playerAlive, this.playerPos.x, this.playerPos.z, this.elapsed);

    // Auto-attack Practice Enemies
    if (this.playerAlive && this.autoAttackTargetId) {
      const target = this.enemies.find((e) => e.id === this.autoAttackTargetId && e.hp > 0);
      if (!target) {
        this.autoAttackTargetId = null;
      } else {
        const dx = target.x - this.playerPos.x;
        const dz = target.z - this.playerPos.z;
        const dist = Math.hypot(dx, dz);
        if (dist <= this.currentChamp.attackRange) {
          this.moveTarget = null;
          this.playerFacing = Math.atan2(dx, dz);
          if (this.attackCooldown <= 0) {
            this.attackCooldown = 1 / this.currentChamp.baseAttackSpeed;
            this.attackAnimTimer = 0.24;
            this.playerRig.animator?.trigger('Attack');
            const isCrit = Math.random() < 0.25;
            sfx.play(isCrit ? 'crit' : 'attack');
            const raw = 82 * (isCrit ? GAME_CONSTANTS.BASE_CRIT_MULTIPLIER : 1);
            const dmg = Math.round(computeMitigatedDamage(raw, 'PHYSICAL', target.armor, target.mr));
            this.vfx.spawnProjectile({
              origin: new THREE.Vector3(this.playerPos.x, 1.35, this.playerPos.z),
              dir: new THREE.Vector3(dx, 0, dz),
              speed: 32,
              range: dist + 0.5,
              radius: 0.45,
              color: isCrit ? 0xfbbf24 : 0x38bdf8,
              targetId: target.id,
            });
            this.damageEnemy(target, dmg, isCrit ? 'CRIT' : 'PHYSICAL');
          }
        } else {
          this.moveTarget = new THREE.Vector3(target.x, 0, target.z);
        }
      }
    }

    // Auto-attack Enemy Turrets (FIX: turrets now take real damage and lose HP!)
    if (this.playerAlive && this.autoAttackTurretId) {
      const tv = this.map.turrets.find((t) => t.spec.id === this.autoAttackTurretId && t.alive);
      if (!tv) {
        this.autoAttackTurretId = null;
      } else {
        const dx = tv.spec.x - this.playerPos.x;
        const dz = tv.spec.z - this.playerPos.z;
        const dist = Math.hypot(dx, dz);
        if (dist <= this.currentChamp.attackRange + 1.8) {
          this.moveTarget = null;
          this.playerFacing = Math.atan2(dx, dz);
          if (this.attackCooldown <= 0) {
            this.attackCooldown = 1 / this.currentChamp.baseAttackSpeed;
            this.attackAnimTimer = 0.24;
            this.playerRig.animator?.trigger('Attack');
            const dmg = Math.round(computeMitigatedDamage(88, 'PHYSICAL', tv.armor, tv.armor));
            this.vfx.spawnProjectile({
              origin: new THREE.Vector3(this.playerPos.x, 1.35, this.playerPos.z),
              dir: new THREE.Vector3(dx, 2.2, dz),
              speed: 30,
              range: dist + 0.5,
              radius: 0.45,
              color: 0x38bdf8,
              targetId: tv.spec.id,
            });
            this.damageLocalTurret(tv, dmg, 'PHYSICAL');
          }
        } else {
          this.moveTarget = new THREE.Vector3(tv.spec.x, 0, tv.spec.z);
        }
      }
    }

    // Local Movement (with A* path queue & sliding collision resolution!)
    const speedWorld = (this.currentChamp.moveSpeed / 36) * (this.moveSpeedBuffTimer > 0 ? 1.3 : 1);
    let isMoving = false;
    if (this.playerAlive) {
      if (this.joystickVec.lengthSq() > 0.002) {
        const step = this.joystickVec.clone().clampLength(0, 1).multiplyScalar(speedWorld * dt);
        const next = slideMove(this.playerPos.x, this.playerPos.z, this.playerPos.x + step.x, this.playerPos.z + step.y, 0.85);
        this.playerPos.set(next.x, getRiftElevation(next.x, next.z), next.z);
        this.playerFacing = Math.atan2(step.x, step.y);
        isMoving = true;
      } else if (this.localPath.length > 0) {
        const wp = this.localPath[0];
        const dx = wp.x - this.playerPos.x;
        const dz = wp.z - this.playerPos.z;
        const dist = Math.hypot(dx, dz);
        if (dist <= 0.45) {
          this.localPath.shift();
          this.moveTarget = this.localPath[0] ? new THREE.Vector3(this.localPath[0].x, 0, this.localPath[0].z) : null;
        } else {
          const moveStep = Math.min(dist, speedWorld * dt);
          const next = slideMove(
            this.playerPos.x,
            this.playerPos.z,
            this.playerPos.x + (dx / dist) * moveStep,
            this.playerPos.z + (dz / dist) * moveStep,
            0.85,
          );
          this.playerPos.set(next.x, getRiftElevation(next.x, next.z), next.z);
          this.playerFacing = Math.atan2(dx, dz);
          isMoving = true;
        }
      } else if (this.moveTarget) {
        const dx = this.moveTarget.x - this.playerPos.x;
        const dz = this.moveTarget.z - this.playerPos.z;
        const dist = Math.hypot(dx, dz);
        if (dist <= 0.25) {
          this.moveTarget = null;
        } else {
          const moveStep = Math.min(dist, speedWorld * dt);
          const next = slideMove(
            this.playerPos.x,
            this.playerPos.z,
            this.playerPos.x + (dx / dist) * moveStep,
            this.playerPos.z + (dz / dist) * moveStep,
            0.85,
          );
          this.playerPos.set(next.x, getRiftElevation(next.x, next.z), next.z);
          this.playerFacing = Math.atan2(dx, dz);
          isMoving = true;
        }
      }
    }

    this.playerPos.y = getRiftElevation(this.playerPos.x, this.playerPos.z);
    this.playerRig.root.position.copy(this.playerPos);
    this.playerRig.root.rotation.y = this.playerFacing;
    this.animateRig(this.playerRig, isMoving, this.elapsed, dt);

    // Local Enemy Turret Firing AI (FIX: turrets now target with laser & fire ramping bolts!)
    for (const tv of this.map.turrets) {
      if (!tv.alive || tv.spec.team !== 'RED') continue;
      tv.attackCooldown = Math.max(0, tv.attackCooldown - dt);
      const dist = Math.hypot(this.playerPos.x - tv.spec.x, this.playerPos.z - tv.spec.z);
      if (this.playerAlive && dist <= tv.spec.attackRange) {
        tv.targetPos = this.playerPos.clone();
        if (tv.attackCooldown <= 0) {
          tv.attackCooldown = 1.2;
          const ramp = 1 + 0.4 * Math.min(3, tv.consecutiveShots);
          tv.consecutiveShots += 1;
          sfx.play('turret_shot');
          const dmg = Math.round(computeMitigatedDamage(165 * ramp, 'PHYSICAL', 52, 40, { percentPen: 0.3 }));
          const bolt = new THREE.Mesh(
            new THREE.SphereGeometry(0.52, 10, 10),
            new THREE.MeshStandardMaterial({ color: 0xef4444, emissive: 0xef4444, emissiveIntensity: 2.6 }),
          );
          bolt.position.set(tv.spec.x, 5.9, tv.spec.z);
          this.scene.add(bolt);
          this.localTurretBolts.push({ mesh: bolt, damage: dmg, speed: 24 });
        }
      } else {
        tv.targetPos = null;
        tv.consecutiveShots = 0;
      }
    }

    // Move local turret homing bolts toward player
    for (let i = this.localTurretBolts.length - 1; i >= 0; i--) {
      const b = this.localTurretBolts[i];
      const target3D = new THREE.Vector3(this.playerPos.x, 1.4, this.playerPos.z);
      const toPlayer = target3D.clone().sub(b.mesh.position);
      const d = toPlayer.length();
      const step = b.speed * dt;
      if (d <= step + 0.7 || !this.playerAlive) {
        if (this.playerAlive) this.damageLocalPlayer(b.damage);
        this.scene.remove(b.mesh);
        b.mesh.geometry.dispose();
        (b.mesh.material as THREE.Material).dispose();
        this.localTurretBolts.splice(i, 1);
      } else {
        b.mesh.position.addScaledVector(toPlayer.normalize(), step);
      }
    }

    // Practice enemies respawn & billboard HP
    for (const e of this.enemies) {
      if (e.hp <= 0) {
        e.respawnTimer -= dt;
        if (e.respawnTimer <= 0) {
          e.hp = e.maxHp;
          e.hpBarFill.scale.x = 1;
          e.group.visible = true;
        }
      } else {
        this.animateRig(e.rig, false, this.elapsed, dt);
        e.group.children.forEach((child) => {
          if (child.position.y > 3.0) child.lookAt(this.camera.position);
        });
      }
    }

    const inEnemyTurretRange = this.map.update(this.elapsed, dt, this.playerPos, this.camera.position);

    // VFX & Q skillshot hits (hits both practice enemies AND enemy turrets!)
    this.vfx.update(dt, (proj) => {
      if (proj.targetId) return false;
      for (const e of this.enemies) {
        if (e.hp <= 0) continue;
        if (Math.hypot(proj.mesh.position.x - e.x, proj.mesh.position.z - e.z) <= proj.radius + e.radius) {
          this.applySkillDamageInRadius('Q', proj.mesh.position, proj.radius + 0.5);
          return true;
        }
      }
      for (const tv of this.map.turrets) {
        if (!tv.alive || tv.spec.team !== 'RED') continue;
        if (Math.hypot(proj.mesh.position.x - tv.spec.x, proj.mesh.position.z - tv.spec.z) <= proj.radius + 1.8) {
          this.applySkillDamageInRadius('Q', proj.mesh.position, proj.radius + 0.8);
          return true;
        }
      }
      return false;
    });

    this.syncHudThrottled(dt, inEnemyTurretRange);
  }

  private animateRig(rig: ChampionRig, isMoving: boolean, elapsed: number, dt: number) {
    if (rig.animator) {
      rig.animator.setLocomotion(isMoving ? 'Run' : 'Idle');
      rig.animator.update(dt);
      return;
    }
    const stride = isMoving ? Math.sin(elapsed * 11) : 0;
    rig.leftLeg.rotation.x = stride * 0.65;
    rig.rightLeg.rotation.x = -stride * 0.65;
    rig.leftArm.rotation.x = -stride * 0.45;
    rig.cape.rotation.x = 0.24 + (isMoving ? 0.22 + Math.sin(elapsed * 9) * 0.08 : Math.sin(elapsed * 2) * 0.04);
    rig.body.position.y = isMoving ? Math.abs(stride) * 0.14 : Math.sin(elapsed * 2.5) * 0.03;
    rig.weaponPivot.rotation.x =
      this.attackAnimTimer > 0
        ? -Math.sin((this.attackAnimTimer / 0.25) * Math.PI) * 1.15
        : stride * 0.35;
  }

  private updateCameraAndLights(dt: number) {
    const { cameraLocked, controlMode } = useGameStore.getState();
    if (cameraLocked || controlMode === 'MOBILE' || this.spaceRecenter) {
      this.cameraTarget.lerp(
        new THREE.Vector3(this.playerPos.x, this.playerPos.y * 0.65, this.playerPos.z),
        Math.min(1, dt * 10),
      );
    } else if (this.edgePanVec.lengthSq() > 0) {
      const panSpeed = 32 * dt;
      const angle = Math.PI / 4;
      const cos = Math.cos(angle);
      const sin = Math.sin(angle);
      const wx = (-this.edgePanVec.x * sin - this.edgePanVec.y * cos) * panSpeed;
      const wz = (this.edgePanVec.x * cos - this.edgePanVec.y * sin) * panSpeed;
      this.panCameraToWorld(this.cameraTarget.x + wx, this.cameraTarget.z + wz);
    }

    this.camera.position.copy(this.cameraTarget).add(CAMERA_OFFSET);
    this.camera.lookAt(this.cameraTarget);
    this.sunLight.position.set(this.cameraTarget.x + 28, 48, this.cameraTarget.z + 18);
    this.sunLight.target.position.copy(this.cameraTarget);
  }

  private createMinionMesh(
    team: string,
    kind: string,
    initialHp: number,
  ): { group: THREE.Group; hpFill: THREE.Mesh; animator?: GlbAnimator; prevHp: number; combatTimer: number } {
    const group = new THREE.Group();
    const isBlue = team === 'BLUE';
    const baseCol = isBlue ? 0x2563eb : 0xe11d48;
    const scale = kind === 'SUPER' ? 1.45 : kind === 'CANNON' ? 1.18 : kind === 'MELEE' ? 0.85 : 0.78;

    const meshHolder = new THREE.Group();
    group.add(meshHolder);

    const body = new THREE.Mesh(
      kind === 'CANNON' ? new THREE.BoxGeometry(0.95, 0.75, 1.25) : new THREE.CapsuleGeometry(0.32, 0.55, 5, 10),
      new THREE.MeshStandardMaterial({
        color: baseCol,
        emissive: kind === 'SUPER' ? baseCol : 0x000000,
        emissiveIntensity: kind === 'SUPER' ? 0.9 : 0,
        roughness: 0.55,
      }),
    );
    body.position.y = 0.65 * scale;
    body.scale.setScalar(scale);
    body.castShadow = true;
    meshHolder.add(body);

    const barGroup = new THREE.Group();
    barGroup.position.set(0, 1.85 * scale + 0.3, 0);
    barGroup.add(
      new THREE.Mesh(
        new THREE.PlaneGeometry(1.4, 0.18),
        new THREE.MeshBasicMaterial({ color: 0x0f172a, side: THREE.DoubleSide }),
      ),
    );
    const hpFill = new THREE.Mesh(
      new THREE.PlaneGeometry(1.32, 0.12),
      new THREE.MeshBasicMaterial({ color: isBlue ? 0x38bdf8 : 0xf43f5e, side: THREE.DoubleSide }),
    );
    hpFill.position.z = 0.02;
    barGroup.add(hpFill);
    group.add(barGroup);

    const entry: { group: THREE.Group; hpFill: THREE.Mesh; animator?: GlbAnimator; prevHp: number; combatTimer: number } = {
      group,
      hpFill,
      prevHp: initialHp,
      combatTimer: 0,
    };

    const teamKey = isBlue ? 'blue' : 'red';
    const glbName =
      kind === 'CANNON' ? `minion_siege_${teamKey}` :
      kind === 'RANGED' || kind === 'CASTER' ? `minion_caster_${teamKey}` :
      `minion_melee_${teamKey}`;
    const glbScale = kind === 'SUPER' ? 1.42 : kind === 'CANNON' ? 0.95 : 0.88;
    void loadOptionalGlb(glbName).then((gltf) => {
      if (!gltf) return;
      meshHolder.clear();
      const { root: inst, animator } = prepareAnimatedGlbInstance(gltf, glbScale, 'Idle');
      meshHolder.add(inst);
      if (animator) {
        animator.update(Math.random() * 0.8);
        entry.animator = animator;
      }
    });

    return entry;
  }

  private createMonsterMesh(
    kind: string,
    initialHp: number,
  ): { group: THREE.Group; hpFill: THREE.Mesh; animator?: GlbAnimator; prevHp: number; combatTimer: number } {
    const group = new THREE.Group();
    const style: Record<string, { color: number; emissive: number; scale: number }> = {
      BLUE_BUFF: { color: 0x1d4ed8, emissive: 0x38bdf8, scale: 1.55 },
      RED_BUFF: { color: 0xb91c1c, emissive: 0xf97316, scale: 1.55 },
      DRAGON: { color: 0xd97706, emissive: 0xf59e0b, scale: 2.2 },
      BARON: { color: 0x581c87, emissive: 0xc084fc, scale: 2.6 },
      WOLVES: { color: 0x64748b, emissive: 0x000000, scale: 1.0 },
      RAPTORS: { color: 0x991b1b, emissive: 0x000000, scale: 0.95 },
      GROMP: { color: 0x15803d, emissive: 0x4ade80, scale: 1.15 },
      KRUGS: { color: 0x78716c, emissive: 0x000000, scale: 1.1 },
    };
    const st = style[kind] ?? style.WOLVES;
    const body = new THREE.Mesh(
      new THREE.IcosahedronGeometry(0.85, 1),
      new THREE.MeshStandardMaterial({
        color: st.color,
        emissive: st.emissive,
        emissiveIntensity: st.emissive ? 1.1 : 0,
        roughness: 0.5,
      }),
    );
    body.scale.set(st.scale, st.scale * 1.15, st.scale);
    body.position.y = 0.9 * st.scale;
    body.castShadow = true;
    const meshHolder = new THREE.Group();
    group.add(meshHolder);
    meshHolder.add(body);

    const barGroup = new THREE.Group();
    barGroup.position.set(0, 2.1 * st.scale + 0.4, 0);
    barGroup.add(
      new THREE.Mesh(
        new THREE.PlaneGeometry(2.4, 0.26),
        new THREE.MeshBasicMaterial({ color: 0x0f172a, side: THREE.DoubleSide }),
      ),
    );
    const hpFill = new THREE.Mesh(
      new THREE.PlaneGeometry(2.28, 0.18),
      new THREE.MeshBasicMaterial({ color: 0xa855f7, side: THREE.DoubleSide }),
    );
    hpFill.position.z = 0.02;
    barGroup.add(hpFill);
    group.add(barGroup);

    const entry: { group: THREE.Group; hpFill: THREE.Mesh; animator?: GlbAnimator; prevHp: number; combatTimer: number } = {
      group,
      hpFill,
      prevHp: initialHp,
      combatTimer: 0,
    };

    const modelByKind: Partial<Record<string, { file: string; scale: number; rotY: number }>> = {
      BLUE_BUFF: { file: 'monster_blue_buff', scale: 0.92, rotY: 0 },
      RED_BUFF: { file: 'monster_red_buff', scale: 0.92, rotY: 0 },
      DRAGON: { file: 'monster_dragon', scale: 0.92, rotY: -Math.PI * 0.75 },
      BARON: { file: 'monster_baron', scale: 1.05, rotY: Math.PI * 0.25 },
      WOLVES: { file: 'monster_wolves', scale: 1.05, rotY: 0 },
      RAPTORS: { file: 'monster_raptors', scale: 1.02, rotY: 0 },
      GROMP: { file: 'monster_gromp', scale: 1.08, rotY: 0 },
      KRUGS: { file: 'monster_krugs', scale: 1.05, rotY: 0 },
    };
    const glbSpec = modelByKind[kind];
    if (glbSpec) {
      loadOptionalGlb(glbSpec.file).then((gltf) => {
        if (!gltf) return;
        meshHolder.clear();
        const { root: inst, animator } = prepareAnimatedGlbInstance(gltf, glbSpec.scale, 'Idle');
        inst.rotation.y = glbSpec.rotY;
        meshHolder.add(inst);
        if (animator) {
          animator.update(Math.random() * 1.5);
          entry.animator = animator;
        }
      });
    }

    return entry;
  }

  private syncHudThrottled(dt: number, inEnemyTurretRange: boolean) {
    this.hudSyncAccum += dt;
    if (this.hudSyncAccum < 0.066) return;
    this.hudSyncAccum = 0;

    // Update Visual Fog of War circles from allied vision sources
    const myTeam = this.getMyTeam();
    const visionCircles: FogVisionCircle[] = [
      { x: this.playerPos.x, z: this.playerPos.z, radius: GAME_CONSTANTS.VISION_CHAMPION_RADIUS },
      { x: MAP_DATA.fountains[myTeam].x, z: MAP_DATA.fountains[myTeam].z, radius: 22 },
    ];
    for (const tv of this.map.turrets) {
      if (tv.alive && tv.spec.team === myTeam) visionCircles.push({ x: tv.spec.x, z: tv.spec.z, radius: 12.5 });
    }
    const minimapUnits: Array<{ id: string; team: 'BLUE' | 'RED' | 'NEUTRAL'; kind: 'MINION' | 'MONSTER' | 'WARD' | 'CHAMP'; x: number; z: number; slug?: string }> = [];
    if (this.serverConnected && this.room?.state) {
      this.room.state.players?.forEach((p: any, id: string) => {
        if (!p.alive || id === this.room?.sessionId) return;
        if (p.team === myTeam) visionCircles.push({ x: p.x, z: p.z, radius: GAME_CONSTANTS.VISION_CHAMPION_RADIUS });
        minimapUnits.push({ id, team: p.team, kind: 'CHAMP', x: p.x, z: p.z, slug: p.championSlug });
      });
      this.room.state.minions?.forEach((m: any, id: string) => {
        if (!m.alive) return;
        if (m.team === myTeam) visionCircles.push({ x: m.x, z: m.z, radius: 8.5 });
        minimapUnits.push({ id, team: m.team, kind: 'MINION', x: m.x, z: m.z });
      });
      this.room.state.monsters?.forEach((mon: any, id: string) => {
        if (!mon.alive) return;
        minimapUnits.push({ id, team: 'NEUTRAL', kind: 'MONSTER', x: mon.x, z: mon.z });
      });
      this.room.state.wards?.forEach((w: any, id: string) => {
        if (w.team === myTeam) visionCircles.push({ x: w.x, z: w.z, radius: GAME_CONSTANTS.VISION_WARD_RADIUS });
        minimapUnits.push({ id, team: w.team, kind: 'WARD', x: w.x, z: w.z });
      });
    }
    this.fog.update(visionCircles);

    const store = useGameStore.getState();
    const nowPerf = performance.now();
    store.pruneFloatingTexts(nowPerf);
    store.pruneKillFeed(nowPerf);

    const allies: AllyPortraitHud[] = [];
    const scoreboard: ScoreboardPlayerHud[] = [];
    if (this.serverConnected && this.room?.state) {
      const sbSrc = this.room.state.scoreboard?.size ? this.room.state.scoreboard : this.room.state.players;
      sbSrc?.forEach((p: any, id: string) => {
        const cfg = this.gameConfig?.champions.find((c) => c.slug === p.championSlug);
        let parsedItems: string[] = [];
        if (typeof p.itemsJson === 'string') {
          try {
            parsedItems = JSON.parse(p.itemsJson);
          } catch {
            parsedItems = [];
          }
        }
        scoreboard.push({
          id,
          name: p.name,
          team: p.team,
          championSlug: p.championSlug,
          championName: cfg?.name ?? p.championSlug,
          isBot: Boolean(p.isBot),
          level: p.level ?? 1,
          kills: p.kills ?? 0,
          deaths: p.deaths ?? 0,
          assists: p.assists ?? 0,
          cs: p.cs ?? 0,
          gold: Math.floor(p.gold ?? 0),
          items: parsedItems,
          spell1: (p.spell1 ?? 'FLASH') as SummonerSpellId,
          spell2: (p.spell2 ?? 'HEAL') as SummonerSpellId,
          alive: Boolean(p.alive),
          respawnTimer: Math.ceil(p.respawnTimer ?? 0),
        });
      });
      this.room.state.players?.forEach((p: any, id: string) => {
        if (p.team === myTeam && id !== this.room?.sessionId) {
          allies.push({
            id,
            name: p.name,
            slug: p.championSlug,
            level: p.level ?? 1,
            hp: Math.round(p.hp ?? 0),
            maxHp: Math.max(1, Math.round(p.maxHp ?? 1)),
            alive: Boolean(p.alive),
            respawnTimer: Math.ceil(p.respawnTimer ?? 0),
            ultReady: (p.rankR ?? 0) > 0 && (p.cdR ?? 0) <= 0.1,
          });
        }
      });
    }

    store.syncHud({
      connected: this.serverConnected,
      myTeam,
      alive: this.playerAlive,
      respawnTimer: Math.ceil(this.respawnTimer),
      level: this.level,
      xp: this.xp,
      xpToNext: this.xpToNext,
      skillPoints: this.skillPoints,
      hp: Math.round(this.hp),
      maxHp: Math.round(this.maxHp),
      shield: Math.round(this.shield),
      mana: Math.round(this.mana),
      maxMana: Math.round(this.maxMana),
      ad: this.ad,
      ap: this.ap,
      armor: this.armor,
      mr: this.mr,
      attackSpeed: this.attackSpeed,
      critChance: this.critChance,
      abilityHaste: this.abilityHaste,
      moveSpeed: this.moveSpeed,
      gold: this.gold,
      kills: this.kills,
      deaths: this.deaths,
      assists: this.assists,
      cs: this.cs,
      blueKills: this.blueKills,
      redKills: this.redKills,
      matchTimeSec: Math.floor(this.elapsed),
      fps: this.currentFps,
      inBush: findBushAt(this.playerPos.x, this.playerPos.z) !== null,
      inEnemyTurretRange,
      recallProgress: this.isRecalling ? Math.min(1, this.recallElapsed / GAME_CONSTANTS.RECALL_DURATION_SEC) : 0,
      playerX: this.playerPos.x,
      playerZ: this.playerPos.z,
      cameraX: this.cameraTarget.x,
      cameraZ: this.cameraTarget.z,
      skillRanks: { ...this.skillRanks },
      skillCooldowns: { ...this.skillCooldowns },
      summonerSpells: [...this.summonerSpells] as [SummonerSpellId, SummonerSpellId],
      summonerCooldowns: [...this.summonerCooldowns] as [number, number],
      ownedItemIds: [...this.ownedItemIds],
      wardCd: this.wardCd,
      blueBuffTimer: this.blueBuffTimer,
      redBuffTimer: this.redBuffTimer,
      baronBuffTimer: this.baronBuffTimer,
      blueDragons: this.blueDragons,
      redDragons: this.redDragons,
      winnerTeam: this.winnerTeam,
      allies,
      scoreboard,
      minimapUnits,
      enemies: this.serverConnected
        ? []
        : this.enemies.map((e) => ({
            id: e.id,
            name: e.name,
            kind: e.kind,
            hp: e.hp,
            maxHp: e.maxHp,
            x: e.x,
            z: e.z,
            color: e.color,
          })),
    });
  }

  private projectOverhead(worldPos: THREE.Vector3): { x: number; y: number; visible: boolean } {
    const p = worldPos.clone().project(this.camera);
    const w = this.container.clientWidth;
    const h = this.container.clientHeight;
    const x = (p.x * 0.5 + 0.5) * w;
    const y = (-p.y * 0.5 + 0.5) * h;
    const visible = p.z >= -1 && p.z <= 1 && x >= -160 && x <= w + 160 && y >= -80 && y <= h + 80;
    return { x, y, visible };
  }

  private updateOverheadBars() {
    this.overhead.beginFrame();
    const myTeam = this.getMyTeam();

    // 1. Champions (Self + visible Allies & Enemies; Server Fog-of-War hides unseen enemies automatically!)
    if (this.serverConnected && this.room?.state) {
      const myId = this.room.sessionId;
      this.room.state.players?.forEach((p: any, id: string) => {
        if (!p.alive) return;
        const pos = id === myId ? this.playerPos : this.remoteRigs.get(id)?.rig.root.position;
        if (!pos) return;
        const proj = this.projectOverhead(new THREE.Vector3(pos.x, pos.y + 3.45, pos.z));
        const relation = id === myId ? 'SELF' : p.team === myTeam ? 'ALLY' : 'ENEMY';
        this.overhead.updateChampion({
          id,
          screenX: proj.x,
          screenY: proj.y,
          visible: proj.visible,
          name: p.name || p.championSlug,
          level: p.level ?? 1,
          hp: p.hp ?? 0,
          maxHp: Math.max(1, p.maxHp ?? 1),
          shield: p.shield ?? 0,
          mana: p.mana ?? 0,
          maxMana: p.maxMana ?? 0,
          resourceType: p.resourceType ?? 'MANA',
          relation,
          ccRemaining: p.ccRemaining ?? 0,
          ccLabel: p.ccLabel ?? '',
        });
      });
    } else {
      // Offline sandbox: self + practice champion
      if (this.playerAlive) {
        const proj = this.projectOverhead(new THREE.Vector3(this.playerPos.x, this.playerPos.y + 3.45, this.playerPos.z));
        this.overhead.updateChampion({
          id: 'self',
          screenX: proj.x,
          screenY: proj.y,
          visible: proj.visible,
          name: this.matchJoin?.name ?? this.currentChamp.name,
          level: this.level,
          hp: this.hp,
          maxHp: this.maxHp,
          shield: this.shield,
          mana: this.mana,
          maxMana: this.maxMana,
          resourceType: this.currentChamp.resourceType,
          relation: 'SELF',
          ccRemaining: 0,
          ccLabel: '',
        });
      }
      for (const e of this.enemies) {
        if (e.kind !== 'CHAMPION' || e.hp <= 0) continue;
        const ey = getRiftElevation(e.x, e.z);
        const proj = this.projectOverhead(new THREE.Vector3(e.x, ey + 3.45, e.z));
        this.overhead.updateChampion({
          id: e.id,
          screenX: proj.x,
          screenY: proj.y,
          visible: proj.visible,
          name: e.name,
          level: 6,
          hp: e.hp,
          maxHp: e.maxHp,
          shield: 0,
          mana: 200,
          maxMana: 200,
          resourceType: 'ENERGY',
          relation: 'ENEMY',
          ccRemaining: 0,
          ccLabel: '',
        });
      }
    }

    // 2. All 22 Turrets (full 100% HP at match start, 1000-HP plating ticks & delayed damage trail)
    for (const tv of this.map.turrets) {
      if (!tv.alive) continue;
      const distCam = Math.hypot(tv.spec.x - this.cameraTarget.x, tv.spec.z - this.cameraTarget.z);
      if (distCam > 54) continue;
      const proj = this.projectOverhead(new THREE.Vector3(tv.spec.x, tv.group.position.y + 7.5, tv.spec.z));
      this.overhead.updateStructure({
        id: tv.spec.id,
        screenX: proj.x,
        screenY: proj.y,
        visible: proj.visible,
        label: tv.spec.team === 'BLUE' ? 'Trụ Xanh' : 'Trụ Đỏ',
        team: tv.spec.team,
        hp: tv.hp,
        maxHp: tv.maxHp,
      });
    }

    // 3. 6 Inhibitors
    for (const inh of this.map.inhibitors) {
      if (!inh.alive) continue;
      if (Math.hypot(inh.x - this.cameraTarget.x, inh.z - this.cameraTarget.z) > 54) continue;
      const iy = getRiftElevation(inh.x, inh.z);
      const proj = this.projectOverhead(new THREE.Vector3(inh.x, iy + 4.3, inh.z));
      this.overhead.updateStructure({
        id: inh.id,
        screenX: proj.x,
        screenY: proj.y,
        visible: proj.visible,
        label: inh.team === 'BLUE' ? 'Nhà Lính Xanh' : 'Nhà Lính Đỏ',
        team: inh.team,
        hp: inh.hp,
        maxHp: inh.maxHp,
      });
    }

    // 4. 2 Nexuses
    for (const nx of this.map.nexuses) {
      if (!nx.alive) continue;
      if (Math.hypot(nx.x - this.cameraTarget.x, nx.z - this.cameraTarget.z) > 58) continue;
      const ny = getRiftElevation(nx.x, nx.z);
      const proj = this.projectOverhead(new THREE.Vector3(nx.x, ny + 7.2, nx.z));
      this.overhead.updateStructure({
        id: nx.id,
        screenX: proj.x,
        screenY: proj.y,
        visible: proj.visible,
        label: nx.team === 'BLUE' ? 'Nhà Chính Xanh' : 'Nhà Chính Đỏ',
        team: nx.team,
        hp: nx.hp,
        maxHp: nx.maxHp,
        wide: true,
      });
    }

    this.overhead.endFrame();
  }

  private renderFrame() {
    if (this.useBloom) {
      this.composer.render();
    } else {
      this.renderer.render(this.scene, this.camera);
    }
    this.updateOverheadBars();
  }

  dispose() {
    this.disposed = true;
    cancelAnimationFrame(this.rafId);
    window.removeEventListener('resize', this.handleResize);
    void this.room?.leave();
    this.overhead.dispose();
    this.fog.dispose();
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }
}
