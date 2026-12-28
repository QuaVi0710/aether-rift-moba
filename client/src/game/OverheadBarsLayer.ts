/**
 * Imperative 60FPS projected HTML/CSS Overhead Bar renderer (0 React re-renders/frame).
 * Renders 1:1 League of Legends Champion Bars (Level, 100/1000 HP notches, Shield, Mana/Energy, Name, CC)
 * and Structure Bars (Turrets, Inhibitors, Nexuses with 1000-HP plating ticks & delayed damage trail).
 */

export interface OverheadChampData {
  id: string;
  screenX: number;
  screenY: number;
  visible: boolean;
  name: string;
  level: number;
  hp: number;
  maxHp: number;
  shield: number;
  mana: number;
  maxMana: number;
  resourceType: string;
  relation: 'SELF' | 'ALLY' | 'ENEMY';
  ccRemaining: number;
  ccLabel: string;
}

export interface OverheadStructureData {
  id: string;
  screenX: number;
  screenY: number;
  visible: boolean;
  label: string;
  team: 'BLUE' | 'RED';
  hp: number;
  maxHp: number;
  wide?: boolean;
}

interface ChampDom {
  root: HTMLDivElement;
  ccWrap: HTMLDivElement;
  ccText: HTMLSpanElement;
  ccFill: HTMLDivElement;
  nameEl: HTMLDivElement;
  lvlEl: HTMLDivElement;
  hpTrail: HTMLDivElement;
  hpFill: HTMLDivElement;
  shieldEl: HTMLDivElement;
  ticksEl: HTMLDivElement;
  resWrap: HTMLDivElement;
  resFill: HTMLDivElement;
  lastMaxHp: number;
  lastRelation: string;
  lastResType: string;
}

interface StructDom {
  root: HTMLDivElement;
  labelEl: HTMLDivElement;
  hpTrail: HTMLDivElement;
  hpFill: HTMLDivElement;
  ticksEl: HTMLDivElement;
  lastMaxHp: number;
  lastTeam: string;
}

function buildNotchBackground(maxHp: number, minorStep: number, majorStep: number): string {
  const safeMax = Math.max(100, maxHp);
  const minorPct = (minorStep / safeMax) * 100;
  const majorPct = (majorStep / safeMax) * 100;
  const layers: string[] = [];
  if (majorPct >= 4 && majorPct < 99) {
    layers.push(
      `repeating-linear-gradient(90deg, transparent 0, transparent calc(${majorPct.toFixed(3)}% - 2px), rgba(1,10,19,0.92) calc(${majorPct.toFixed(3)}% - 2px), rgba(1,10,19,0.92) ${majorPct.toFixed(3)}%)`,
    );
  }
  if (minorPct >= 3.2 && minorPct < 99) {
    layers.push(
      `repeating-linear-gradient(90deg, transparent 0, transparent calc(${minorPct.toFixed(3)}% - 1px), rgba(1,10,19,0.58) calc(${minorPct.toFixed(3)}% - 1px), rgba(1,10,19,0.58) ${minorPct.toFixed(3)}%)`,
    );
  }
  return layers.join(', ');
}

export class OverheadBarsLayer {
  private readonly host: HTMLDivElement;
  private readonly champEls = new Map<string, ChampDom>();
  private readonly structEls = new Map<string, StructDom>();
  private readonly seenChamps = new Set<string>();
  private readonly seenStructs = new Set<string>();

  constructor(container: HTMLElement) {
    this.host = document.createElement('div');
    this.host.style.cssText =
      'position:absolute;inset:0;pointer-events:none;overflow:hidden;z-index:6;user-select:none;font-family:system-ui,-apple-system,sans-serif;';
    container.appendChild(this.host);
  }

  beginFrame() {
    this.seenChamps.clear();
    this.seenStructs.clear();
  }

  updateChampion(d: OverheadChampData) {
    this.seenChamps.add(d.id);
    let dom = this.champEls.get(d.id);
    if (!dom) {
      dom = this.createChampDom();
      this.champEls.set(d.id, dom);
      this.host.appendChild(dom.root);
    }

    if (!d.visible) {
      dom.root.style.display = 'none';
      return;
    }

    dom.root.style.display = 'block';
    dom.root.style.transform = `translate3d(${Math.round(d.screenX)}px, ${Math.round(d.screenY)}px, 0) translate(-50%, -100%)`;

    // Name & Level
    if (dom.nameEl.textContent !== d.name) dom.nameEl.textContent = d.name;
    const lvlStr = String(d.level);
    if (dom.lvlEl.textContent !== lvlStr) dom.lvlEl.textContent = lvlStr;

    // CC bar
    if (d.ccRemaining > 0 && d.ccLabel) {
      dom.ccWrap.style.display = 'flex';
      dom.ccText.textContent = `${d.ccLabel} ${d.ccRemaining.toFixed(1)}s`;
      dom.ccFill.style.width = `${Math.max(5, Math.min(100, (d.ccRemaining / 2.5) * 100))}%`;
    } else {
      dom.ccWrap.style.display = 'none';
    }

    // Relation colors (1:1 LoL: Self=Bright Green, Ally=Blue, Enemy=Deep Crimson)
    if (dom.lastRelation !== d.relation) {
      dom.lastRelation = d.relation;
      dom.hpFill.style.background =
        d.relation === 'SELF'
          ? 'linear-gradient(180deg, #4ade80 0%, #16a34a 100%)'
          : d.relation === 'ALLY'
            ? 'linear-gradient(180deg, #38bdf8 0%, #0284c7 100%)'
            : 'linear-gradient(180deg, #ef4444 0%, #991b1b 100%)';
      dom.nameEl.style.color =
        d.relation === 'SELF' ? '#fef08a' : d.relation === 'ALLY' ? '#bae6fd' : '#fecaca';
    }

    const safeMaxHp = Math.max(1, d.maxHp);
    const totalCap = Math.max(safeMaxHp, d.hp + d.shield);
    const hpPct = Math.max(0, Math.min(100, (d.hp / totalCap) * 100));
    const shieldPct = Math.max(0, Math.min(100 - hpPct, (d.shield / totalCap) * 100));

    dom.hpFill.style.width = `${hpPct}%`;
    dom.hpTrail.style.width = `${hpPct}%`;
    if (shieldPct > 0.2) {
      dom.shieldEl.style.display = 'block';
      dom.shieldEl.style.left = `${hpPct}%`;
      dom.shieldEl.style.width = `${shieldPct}%`;
    } else {
      dom.shieldEl.style.display = 'none';
    }

    // Dynamic 100 HP / 1000 HP LoL tick grid
    if (Math.abs(dom.lastMaxHp - totalCap) > 10) {
      dom.lastMaxHp = totalCap;
      dom.ticksEl.style.backgroundImage = buildNotchBackground(totalCap, 100, 1000);
    }

    // Resource Bar (Mana=Blue, Energy=Gold, NONE=Hidden)
    if (d.resourceType === 'NONE' || d.maxMana <= 0) {
      dom.resWrap.style.display = 'none';
    } else {
      dom.resWrap.style.display = 'block';
      if (dom.lastResType !== d.resourceType) {
        dom.lastResType = d.resourceType;
        dom.resFill.style.background =
          d.resourceType === 'ENERGY'
            ? 'linear-gradient(180deg, #fde047 0%, #ca8a04 100%)'
            : 'linear-gradient(180deg, #38bdf8 0%, #1d4ed8 100%)';
      }
      const resPct = Math.max(0, Math.min(100, (d.mana / Math.max(1, d.maxMana)) * 100));
      dom.resFill.style.width = `${resPct}%`;
    }
  }

  updateStructure(d: OverheadStructureData) {
    this.seenStructs.add(d.id);
    let dom = this.structEls.get(d.id);
    if (!dom) {
      dom = this.createStructDom(Boolean(d.wide));
      this.structEls.set(d.id, dom);
      this.host.appendChild(dom.root);
    }

    if (!d.visible || d.hp <= 0) {
      dom.root.style.display = 'none';
      return;
    }

    dom.root.style.display = 'block';
    dom.root.style.transform = `translate3d(${Math.round(d.screenX)}px, ${Math.round(d.screenY)}px, 0) translate(-50%, -100%)`;

    const safeMax = Math.max(1, d.maxHp);
    const pct = Math.max(0, Math.min(100, (d.hp / safeMax) * 100));
    const txt = `${d.label} · ${Math.ceil(d.hp)} / ${Math.round(safeMax)}`;
    if (dom.labelEl.textContent !== txt) dom.labelEl.textContent = txt;

    if (dom.lastTeam !== d.team) {
      dom.lastTeam = d.team;
      dom.hpFill.style.background =
        d.team === 'BLUE'
          ? 'linear-gradient(180deg, #38bdf8 0%, #0369a1 100%)'
          : 'linear-gradient(180deg, #f87171 0%, #b91c1c 100%)';
      dom.labelEl.style.color = d.team === 'BLUE' ? '#bae6fd' : '#fecaca';
    }

    dom.hpFill.style.width = `${pct}%`;
    dom.hpTrail.style.width = `${pct}%`;

    if (Math.abs(dom.lastMaxHp - safeMax) > 10) {
      dom.lastMaxHp = safeMax;
      // 1000 HP bold plating divisions + 250 HP minor ticks
      dom.ticksEl.style.backgroundImage = buildNotchBackground(safeMax, 250, 1000);
    }
  }

  endFrame() {
    for (const [id, dom] of this.champEls.entries()) {
      if (!this.seenChamps.has(id)) {
        dom.root.remove();
        this.champEls.delete(id);
      }
    }
    for (const [id, dom] of this.structEls.entries()) {
      if (!this.seenStructs.has(id)) {
        dom.root.remove();
        this.structEls.delete(id);
      }
    }
  }

  dispose() {
    this.host.remove();
    this.champEls.clear();
    this.structEls.clear();
  }

  private createChampDom(): ChampDom {
    const root = document.createElement('div');
    root.style.cssText = 'position:absolute;top:0;left:0;will-change:transform;display:none;';

    const ccWrap = document.createElement('div');
    ccWrap.style.cssText =
      'display:none;flex-direction:column;align-items:center;margin-bottom:2px;';
    const ccText = document.createElement('span');
    ccText.style.cssText =
      'font-size:9px;font-weight:900;letter-spacing:.06em;color:#fef08a;text-shadow:0 1px 3px #000;';
    const ccTrack = document.createElement('div');
    ccTrack.style.cssText =
      'width:76px;height:3px;background:rgba(1,10,19,.85);border:1px solid #c89b3c;border-radius:2px;overflow:hidden;';
    const ccFill = document.createElement('div');
    ccFill.style.cssText = 'height:100%;background:#ffffff;width:100%;';
    ccTrack.appendChild(ccFill);
    ccWrap.append(ccText, ccTrack);

    const nameEl = document.createElement('div');
    nameEl.style.cssText =
      'text-align:center;font-size:10px;font-weight:700;line-height:1.1;margin-bottom:2px;white-space:nowrap;text-shadow:0 1px 3px #000,0 0 4px #000;';

    const frame = document.createElement('div');
    frame.style.cssText =
      'display:flex;align-items:stretch;background:#010a13;border:1.5px solid #c89b3c;border-radius:3px;box-shadow:0 2px 6px rgba(0,0,0,0.85);overflow:hidden;';

    const lvlEl = document.createElement('div');
    lvlEl.style.cssText =
      'min-width:20px;display:flex;align-items:center;justify-content:center;background:#0a1428;border-right:1px solid #785a28;color:#f0e6d2;font-size:10px;font-weight:900;padding:0 3px;';

    const barsCol = document.createElement('div');
    barsCol.style.cssText = 'display:flex;flex-direction:column;width:106px;';

    const hpTrack = document.createElement('div');
    hpTrack.style.cssText = 'position:relative;height:11px;background:#0f172a;overflow:hidden;';
    const hpTrail = document.createElement('div');
    hpTrail.style.cssText =
      'position:absolute;top:0;left:0;bottom:0;background:#fde68a;transition:width 340ms ease-out;';
    const hpFill = document.createElement('div');
    hpFill.style.cssText = 'position:absolute;top:0;left:0;bottom:0;';
    const shieldEl = document.createElement('div');
    shieldEl.style.cssText =
      'position:absolute;top:0;bottom:0;background:rgba(241,245,249,0.92);display:none;';
    const ticksEl = document.createElement('div');
    ticksEl.style.cssText = 'position:absolute;inset:0;pointer-events:none;';
    hpTrack.append(hpTrail, hpFill, shieldEl, ticksEl);

    const resWrap = document.createElement('div');
    resWrap.style.cssText =
      'position:relative;height:4px;background:#09111f;border-top:1px solid #010a13;overflow:hidden;';
    const resFill = document.createElement('div');
    resFill.style.cssText = 'height:100%;width:100%;';
    resWrap.appendChild(resFill);

    barsCol.append(hpTrack, resWrap);
    frame.append(lvlEl, barsCol);
    root.append(ccWrap, nameEl, frame);

    return {
      root,
      ccWrap,
      ccText,
      ccFill,
      nameEl,
      lvlEl,
      hpTrail,
      hpFill,
      shieldEl,
      ticksEl,
      resWrap,
      resFill,
      lastMaxHp: 0,
      lastRelation: '',
      lastResType: '',
    };
  }

  private createStructDom(wide: boolean): StructDom {
    const root = document.createElement('div');
    root.style.cssText = 'position:absolute;top:0;left:0;will-change:transform;display:none;';

    const labelEl = document.createElement('div');
    labelEl.style.cssText =
      'text-align:center;font-size:10px;font-weight:800;line-height:1.1;margin-bottom:2px;white-space:nowrap;text-shadow:0 1px 3px #000,0 0 4px #000;';

    const track = document.createElement('div');
    track.style.cssText = `position:relative;width:${wide ? 142 : 122}px;height:10px;background:#010a13;border:1.5px solid #c89b3c;border-radius:3px;box-shadow:0 2px 6px rgba(0,0,0,0.85);overflow:hidden;`;

    const hpTrail = document.createElement('div');
    hpTrail.style.cssText =
      'position:absolute;top:0;left:0;bottom:0;background:#fef08a;transition:width 360ms ease-out;';
    const hpFill = document.createElement('div');
    hpFill.style.cssText = 'position:absolute;top:0;left:0;bottom:0;';
    const ticksEl = document.createElement('div');
    ticksEl.style.cssText = 'position:absolute;inset:0;pointer-events:none;';

    track.append(hpTrail, hpFill, ticksEl);
    root.append(labelEl, track);

    return {
      root,
      labelEl,
      hpTrail,
      hpFill,
      ticksEl,
      lastMaxHp: 0,
      lastTeam: '',
    };
  }
}
