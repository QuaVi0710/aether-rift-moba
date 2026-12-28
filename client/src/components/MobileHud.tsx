import type React from 'react';
import { useRef, useState } from 'react';
import {
  FALLBACK_ICONS,
  SUMMONER_VI,
  getChampionCircleIconUrl,
  getSkillIconUrl,
  getSpellIconUrl,
} from '@moba/shared';
import { useGameStore } from '../store/useGameStore.ts';
import type { MobaEngine } from '../game/MobaEngine.ts';
import { Minimap } from './Minimap.tsx';

interface MobileHudProps {
  engineRef: React.RefObject<MobaEngine | null>;
}

type ActiveSlot = 'Q' | 'W' | 'E' | 'R';

interface JoystickVisual {
  active: boolean;
  pointerId: number | null;
  originX: number;
  originY: number;
  knobX: number;
  knobY: number;
}

interface SkillDragState {
  slot: ActiveSlot;
  pointerId: number;
  startX: number;
  startY: number;
  curX: number;
  curY: number;
  cancelling: boolean;
}

const ARC_OFFSETS: Record<ActiveSlot, { right: number; bottom: number }> = {
  Q: { right: 158, bottom: 26 },
  W: { right: 146, bottom: 102 },
  E: { right: 98, bottom: 162 },
  R: { right: 24, bottom: 184 },
};

export function MobileHud({ engineRef }: MobileHudProps) {
  const hud = useGameStore((s) => s.hud);
  const pingNotice = useGameStore((s) => s.pingNotice);
  const toggleSettings = useGameStore((s) => s.toggleSettings);
  const toggleShop = useGameStore((s) => s.toggleShop);
  const showPing = useGameStore((s) => s.showPing);

  const cancelZoneRef = useRef<HTMLDivElement | null>(null);
  const [joy, setJoy] = useState<JoystickVisual>({
    active: false,
    pointerId: null,
    originX: 110,
    originY: 0,
    knobX: 0,
    knobY: 0,
  });
  const [skillDrag, setSkillDrag] = useState<SkillDragState | null>(null);

  const MAX_JOY_RADIUS = 56;
  const MAX_AIM_RADIUS = 64;

  const onJoyDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (joy.active) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    setJoy({ active: true, pointerId: e.pointerId, originX: e.clientX, originY: e.clientY, knobX: 0, knobY: 0 });
  };

  const onJoyMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!joy.active || e.pointerId !== joy.pointerId) return;
    const dx = e.clientX - joy.originX;
    const dy = e.clientY - joy.originY;
    const dist = Math.hypot(dx, dy);
    const clamped = Math.min(dist, MAX_JOY_RADIUS);
    const nx = dist > 0.5 ? (dx / dist) * (clamped / MAX_JOY_RADIUS) : 0;
    const ny = dist > 0.5 ? (dy / dist) * (clamped / MAX_JOY_RADIUS) : 0;
    setJoy((prev) => ({
      ...prev,
      knobX: dist > 0.5 ? (dx / dist) * clamped : 0,
      knobY: dist > 0.5 ? (dy / dist) * clamped : 0,
    }));
    engineRef.current?.setJoystickInput(nx, ny);
  };

  const onJoyUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerId !== joy.pointerId) return;
    setJoy((prev) => ({ ...prev, active: false, pointerId: null, knobX: 0, knobY: 0 }));
    engineRef.current?.setJoystickInput(0, 0);
  };

  const isInsideCancelZone = (x: number, y: number): boolean => {
    const rect = cancelZoneRef.current?.getBoundingClientRect();
    if (!rect) return false;
    return x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom;
  };

  const onSkillDown = (slot: ActiveSlot, e: React.PointerEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    setSkillDrag({
      slot,
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      curX: e.clientX,
      curY: e.clientY,
      cancelling: false,
    });
    engineRef.current?.beginSkillAim(slot);
  };

  const onSkillMove = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (!skillDrag || e.pointerId !== skillDrag.pointerId) return;
    e.stopPropagation();
    const dx = e.clientX - skillDrag.startX;
    const dy = e.clientY - skillDrag.startY;
    const cancelling = isInsideCancelZone(e.clientX, e.clientY);
    setSkillDrag((prev) => (prev ? { ...prev, curX: e.clientX, curY: e.clientY, cancelling } : null));

    if (cancelling) {
      engineRef.current?.cancelAim();
    } else if (Math.hypot(dx, dy) > 8) {
      const dist = Math.hypot(dx, dy);
      const scale = Math.min(1, dist / MAX_AIM_RADIUS);
      engineRef.current?.updateAimFromJoystick(skillDrag.slot, (dx / dist) * scale, (dy / dist) * scale);
    }
  };

  const onSkillUp = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (!skillDrag || e.pointerId !== skillDrag.pointerId) return;
    e.stopPropagation();
    const draggedDist = Math.hypot(e.clientX - skillDrag.startX, e.clientY - skillDrag.startY);
    const shouldCancel = isInsideCancelZone(e.clientX, e.clientY);
    const slot = skillDrag.slot;
    setSkillDrag(null);

    if (shouldCancel) {
      engineRef.current?.cancelAim();
    } else {
      if (draggedDist < 12) engineRef.current?.cancelAim();
      engineRef.current?.castSkill(slot);
    }
  };

  const hpPct = Math.max(0, Math.min(100, (hud.hp / Math.max(1, hud.maxHp)) * 100));
  const manaPct = Math.max(0, Math.min(100, (hud.mana / Math.max(1, hud.maxMana)) * 100));
  const enemyChamps = hud.scoreboard.filter((p) => p.team !== hud.myTeam && p.alive);

  return (
    <div className="pointer-events-none fixed inset-0 z-10 overflow-hidden select-none text-[#f0e6d2]">
      {/* Left Touch Zone for Floating 360° Virtual Joystick */}
      <div
        className="pointer-events-auto absolute bottom-0 left-0 h-[62%] w-[46%] touch-none"
        onPointerDown={onJoyDown}
        onPointerMove={onJoyMove}
        onPointerUp={onJoyUp}
        onPointerCancel={onJoyUp}
      >
        <div
          style={
            joy.active
              ? { left: joy.originX - 64, top: joy.originY - 64, position: 'fixed' }
              : { left: 44, bottom: 38, position: 'absolute' }
          }
          className={`flex h-32 w-32 items-center justify-center rounded-full border-2 transition-opacity ${
            joy.active ? 'border-[#0ac8b9] bg-[#0a1428]/60 opacity-100' : 'border-[#785a28]/60 bg-[#010a13]/35 opacity-65'
          }`}
        >
          <div
            style={{ transform: `translate(${joy.knobX}px, ${joy.knobY}px)` }}
            className="h-12 w-12 rounded-full border-2 border-[#c89b3c] bg-[#0ac8b9]/75 shadow-lg"
          />
        </div>
      </div>

      {/* Top-Left: Wild Rift Minimap + Quick-Buy + Quick Pings */}
      <div className="pointer-events-auto absolute top-2.5 left-2.5 flex items-start gap-2">
        <div className="rounded border border-[#785a28] bg-[#010a13] p-0.5">
          <Minimap engineRef={engineRef} sizePx={132} />
        </div>
        <div className="flex flex-col gap-1.5">
          <button
            type="button"
            onClick={() => toggleShop(true)}
            className="flex items-center gap-1.5 rounded border border-[#c89b3c] bg-[#0a1428]/95 px-2.5 py-1.5 text-xs font-bold text-[#c89b3c] shadow-lg active:scale-95"
          >
            <span>🪙 {Math.floor(hud.gold)} Vàng</span>
            <span className="rounded bg-[#1e2328] px-1 text-[10px]">Cửa Hàng</span>
          </button>
          <div className="flex gap-1">
            <button
              type="button"
              onClick={() => showPing('⚔ Báo hiệu: Tấn công!')}
              className="rounded border border-rose-500/60 bg-[#010a13]/90 px-2 py-1 text-[11px] font-bold text-rose-300"
            >
              ⚔ Đánh
            </button>
            <button
              type="button"
              onClick={() => showPing('⚠ Báo hiệu: Rút lui!')}
              className="rounded border border-[#c89b3c]/60 bg-[#010a13]/90 px-2 py-1 text-[11px] font-bold text-[#c89b3c]"
            >
              ⚠ Lùi
            </button>
          </div>
        </div>
      </div>

      {/* Top-Center Compact Champion Strip */}
      <div className="absolute top-1.5 left-1/2 flex -translate-x-1/2 flex-col items-center gap-1">
        <div className="flex items-center gap-2 rounded-lg border border-[#785a28] bg-[#010a13]/92 px-2.5 py-1 shadow">
          <img
            src={getChampionCircleIconUrl(hud.championSlug)}
            alt={hud.championName}
            onError={(e) => { (e.currentTarget as HTMLImageElement).src = FALLBACK_ICONS.championCircle; }}
            className="h-8 w-8 rounded-full border border-[#c89b3c] object-cover"
          />
          <div className="w-40 space-y-0.5">
            <div className="flex justify-between text-[10px] font-bold">
              <span className="text-[#c89b3c]">Cấp {hud.level} {hud.championName}</span>
              <span className="text-emerald-300">{hud.hp}/{hud.maxHp}</span>
            </div>
            <div className="h-2 w-full overflow-hidden rounded bg-[#09131d]">
              <div className="h-full bg-emerald-400" style={{ width: `${hpPct}%` }} />
            </div>
            {hud.resourceType !== 'NONE' && (
              <div className="h-1.5 w-full overflow-hidden rounded bg-[#09131d]">
                <div
                  className={hud.resourceType === 'ENERGY' ? 'h-full bg-yellow-400' : 'h-full bg-sky-400'}
                  style={{ width: `${manaPct}%` }}
                />
              </div>
            )}
          </div>
        </div>
        {hud.inEnemyTurretRange && (
          <div className="rounded-full bg-rose-700/95 px-3 py-0.5 text-[10px] font-bold text-white">
            ⚠ TẦM BẮN TRỤ ĐỊCH
          </div>
        )}
        {pingNotice && (
          <div className="rounded-full border border-[#0ac8b9] bg-[#010a13]/95 px-3 py-0.5 text-[11px] font-semibold text-[#0ac8b9]">
            {pingNotice}
          </div>
        )}
      </div>

      {/* Top-Right Score + Settings + Portrait Lock */}
      <div className="pointer-events-auto absolute top-2.5 right-2.5 flex flex-col items-end gap-2">
        <div className="flex items-center gap-2 rounded-lg border border-[#785a28] bg-[#010a13]/92 px-2.5 py-1 text-[11px]">
          <span className="font-black text-sky-400">{hud.blueKills}</span>
          <span className="text-[#785a28]">-</span>
          <span className="font-black text-rose-400">{hud.redKills}</span>
          <span className="font-bold text-[#f0e6d2]">
            {hud.kills}/{hud.deaths}/{hud.assists}
          </span>
          <button
            type="button"
            onClick={() => toggleSettings(true)}
            className="rounded border border-[#785a28] bg-[#0a1428] px-2 py-0.5 font-bold text-[#c89b3c]"
          >
            ⚙ Cài Đặt
          </button>
        </div>

        {/* Enemy Champion Portrait Lock */}
        <div className="flex gap-1.5">
          {enemyChamps.slice(0, 4).map((en) => {
            const locked = hud.lockedTargetId === en.id;
            return (
              <button
                key={en.id}
                type="button"
                onClick={() => engineRef.current?.lockTarget(locked ? null : en.id)}
                className={`h-11 w-11 overflow-hidden rounded-full border-2 bg-[#0a1428] shadow-lg ${
                  locked ? 'border-[#c89b3c] ring-2 ring-[#c89b3c]' : 'border-rose-500/80'
                }`}
                title={`Khóa mục tiêu ${en.championName}`}
              >
                <img
                  src={getChampionCircleIconUrl(en.championSlug)}
                  alt={en.championName}
                  onError={(e) => { (e.currentTarget as HTMLImageElement).src = FALLBACK_ICONS.championCircle; }}
                  className="h-full w-full object-cover"
                />
              </button>
            );
          })}
        </div>
      </div>

      {/* Cancel Zone */}
      {skillDrag && (
        <div
          ref={cancelZoneRef}
          className={`fixed top-28 right-8 flex h-16 w-16 items-center justify-center rounded-full border-2 text-xs font-black shadow-2xl transition ${
            skillDrag.cancelling ? 'scale-125 border-white bg-rose-600 text-white' : 'border-rose-400 bg-rose-950/90 text-rose-200'
          }`}
        >
          ✕ HỦY
        </div>
      )}

      {/* Bottom-Right Wild Rift Skill Arc + Attack Cluster */}
      <div className="pointer-events-auto absolute right-0 bottom-0 h-72 w-72 touch-none">
        <button
          type="button"
          onClick={() => engineRef.current?.startRecall()}
          className="absolute right-[244px] bottom-5 flex h-11 w-11 items-center justify-center rounded-full border-2 border-[#0ac8b9] bg-[#0c2733]/95 text-[10px] font-black text-[#0ac8b9] active:scale-95"
        >
          Về
        </button>
        <button
          type="button"
          onClick={() => engineRef.current?.castSummoner(0)}
          className="absolute right-[216px] bottom-16 h-11 w-11 overflow-hidden rounded-full border-2 border-[#c89b3c] bg-[#0a1428]/95 active:scale-95"
          title={SUMMONER_VI[hud.summonerSpells[0]]?.name}
        >
          <img
            src={getSpellIconUrl(hud.summonerSpells[0])}
            alt={hud.summonerSpells[0]}
            onError={(e) => { (e.currentTarget as HTMLImageElement).src = FALLBACK_ICONS.spell; }}
            className="h-full w-full object-cover"
          />
          {hud.summonerCooldowns[0] > 0 && (
            <span className="absolute inset-0 flex items-center justify-center bg-[#010a13]/75 text-xs font-black text-white">
              {Math.ceil(hud.summonerCooldowns[0])}
            </span>
          )}
        </button>
        <button
          type="button"
          onClick={() => engineRef.current?.castSummoner(1)}
          className="absolute right-[198px] bottom-[114px] h-11 w-11 overflow-hidden rounded-full border-2 border-emerald-400 bg-[#0a1428]/95 active:scale-95"
          title={SUMMONER_VI[hud.summonerSpells[1]]?.name}
        >
          <img
            src={getSpellIconUrl(hud.summonerSpells[1])}
            alt={hud.summonerSpells[1]}
            onError={(e) => { (e.currentTarget as HTMLImageElement).src = FALLBACK_ICONS.spell; }}
            className="h-full w-full object-cover"
          />
          {hud.summonerCooldowns[1] > 0 && (
            <span className="absolute inset-0 flex items-center justify-center bg-[#010a13]/75 text-xs font-black text-white">
              {Math.ceil(hud.summonerCooldowns[1])}
            </span>
          )}
        </button>

        {(['Q', 'W', 'E', 'R'] as const).map((slot) => {
          const pos = ARC_OFFSETS[slot];
          const cd = hud.skillCooldowns[slot];
          const skill = hud.skillsUi[slot];
          const isAiming = skillDrag?.slot === slot;
          return (
            <button
              key={slot}
              type="button"
              style={{ right: pos.right, bottom: pos.bottom }}
              onPointerDown={(e) => onSkillDown(slot, e)}
              onPointerMove={onSkillMove}
              onPointerUp={onSkillUp}
              onPointerCancel={onSkillUp}
              className={`absolute h-14 w-14 overflow-hidden rounded-full border-2 shadow-xl transition ${
                isAiming ? 'scale-110 border-[#f0e6d2] ring-2 ring-[#c89b3c]' : 'border-[#c89b3c] bg-[#010a13]/95'
              }`}
            >
              <img
                src={getSkillIconUrl(hud.championSlug, slot)}
                alt={skill.name}
                onError={(e) => { (e.currentTarget as HTMLImageElement).src = FALLBACK_ICONS.skill; }}
                className={`h-full w-full object-cover ${cd > 0 ? 'brightness-50' : ''}`}
              />
              <span className="absolute inset-x-0 bottom-0 bg-[#010a13]/75 text-center text-[9px] font-black text-[#f0e6d2]">
                {slot}
              </span>
              {cd > 0 && (
                <span className="absolute inset-0 flex items-center justify-center bg-[#010a13]/75 text-sm font-black text-white">
                  {cd.toFixed(1)}
                </span>
              )}
            </button>
          );
        })}

        <button
          type="button"
          onClick={() => engineRef.current?.mobileAttack('MINION')}
          className="absolute right-[98px] bottom-5 flex h-11 w-11 items-center justify-center rounded-full border-2 border-[#785a28] bg-[#0a1428]/95 text-[10px] font-bold text-[#f0e6d2] active:scale-95"
        >
          Lính
        </button>
        <button
          type="button"
          onClick={() => engineRef.current?.mobileAttack('TURRET')}
          className="absolute right-5 bottom-[112px] flex h-11 w-11 items-center justify-center rounded-full border-2 border-[#785a28] bg-[#0a1428]/95 text-[10px] font-bold text-[#f0e6d2] active:scale-95"
        >
          Trụ
        </button>
        <button
          type="button"
          onClick={() => engineRef.current?.mobileAttack('CHAMPION')}
          className="absolute right-4 bottom-4 flex h-22 w-22 items-center justify-center rounded-full border-4 border-[#c89b3c] bg-gradient-to-br from-rose-700 to-amber-600 text-2xl font-black text-white shadow-2xl active:scale-95"
        >
          ⚔
        </button>
      </div>
    </div>
  );
}
