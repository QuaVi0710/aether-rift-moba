import type React from 'react';
import {
  FALLBACK_ICONS,
  SUMMONER_VI,
  getChampionCircleIconUrl,
  getItemIconUrl,
  getSkillIconUrl,
  getSpellIconUrl,
} from '@moba/shared';
import { useGameStore } from '../store/useGameStore.ts';
import type { MobaEngine } from '../game/MobaEngine.ts';
import { Minimap } from './Minimap.tsx';

interface PcHudProps {
  engineRef: React.RefObject<MobaEngine | null>;
}

const SLOTS = ['Q', 'W', 'E', 'R'] as const;

function formatTime(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export function PcHud({ engineRef }: PcHudProps) {
  const hud = useGameStore((s) => s.hud);
  const gameConfig = useGameStore((s) => s.gameConfig);
  const cameraLocked = useGameStore((s) => s.cameraLocked);
  const pendingSkillSlot = useGameStore((s) => s.pendingSkillSlot);
  const attackMoveActive = useGameStore((s) => s.attackMoveActive);
  const setCameraLocked = useGameStore((s) => s.setCameraLocked);
  const toggleSettings = useGameStore((s) => s.toggleSettings);
  const toggleShop = useGameStore((s) => s.toggleShop);

  const hpPct = Math.max(0, Math.min(100, (hud.hp / Math.max(1, hud.maxHp)) * 100));
  const shieldPct = Math.max(0, Math.min(100 - hpPct, (hud.shield / Math.max(1, hud.maxHp)) * 100));
  const manaPct = Math.max(0, Math.min(100, (hud.mana / Math.max(1, hud.maxMana)) * 100));
  const xpPct = Math.max(0, Math.min(1, hud.xp / Math.max(1, hud.xpToNext)));
  const xpCirc = 2 * Math.PI * 31;

  return (
    <div className="pointer-events-none fixed inset-0 z-10 select-none text-[#f0e6d2]">
      {/* Top-Right 1:1 LoL Team Score, KDA, CS & Match Timer */}
      <div className="pointer-events-auto absolute top-2.5 right-3 flex items-center gap-2.5 rounded-lg border border-[#785a28] bg-[#010a13]/92 px-3.5 py-1.5 text-xs shadow-xl backdrop-blur">
        <div className="flex items-center gap-1.5 font-black">
          <span className="text-sky-400">{hud.blueKills}</span>
          <span className="text-[10px] text-[#785a28]">vs</span>
          <span className="text-rose-400">{hud.redKills}</span>
        </div>
        <span className="text-[#463714]">|</span>
        <span className="font-bold text-[#f0e6d2]" title="Hạ gục / Bị hạ gục / Hỗ trợ">
          ⚔ {hud.kills}/{hud.deaths}/{hud.assists}
        </span>
        <span className="font-semibold text-[#c89b3c]" title="Chỉ số lính">
          🌾 {hud.cs}
        </span>
        <span className="font-mono text-[#cdbe91]">{formatTime(hud.matchTimeSec)}</span>
        <span className="text-[#463714]">|</span>
        <span className="font-mono text-[11px] text-emerald-400">{hud.fps} FPS</span>
        <button
          type="button"
          onClick={() => setCameraLocked(!cameraLocked)}
          className={`rounded border px-2 py-0.5 text-[11px] font-bold transition ${
            cameraLocked
              ? 'border-[#0ac8b9]/60 bg-[#0c2733] text-[#0ac8b9]'
              : 'border-[#463714] bg-[#0a1428] text-[#a09b8c]'
          }`}
          title="Khóa / Mở Camera (Y)"
        >
          {cameraLocked ? 'Khóa Cam (Y)' : 'Tự Do (Y)'}
        </button>
        <button
          type="button"
          onClick={() => toggleSettings(true)}
          className="rounded border border-[#785a28] bg-[#0a1428] px-2.5 py-0.5 text-[11px] font-bold text-[#c89b3c] hover:border-[#c89b3c]"
        >
          ⚙ Cài Đặt
        </button>
      </div>

      {/* Status Warnings (Death / Buffs / Turret Aggro / Bush Stealth / Recall Bar) */}
      <div className="absolute bottom-36 left-1/2 flex -translate-x-1/2 flex-col items-center gap-1.5">
        {!hud.alive && (
          <div className="rounded-lg border-2 border-rose-500 bg-[#010a13]/95 px-5 py-2 text-sm font-black text-rose-300 shadow-2xl">
            BẠN ĐÃ BỊ HẠ GỤC — Hồi sinh sau {hud.respawnTimer} giây
          </div>
        )}
        {(hud.blueBuffTimer > 0 || hud.redBuffTimer > 0 || hud.baronBuffTimer > 0 || hud.blueDragons > 0 || hud.redDragons > 0) && (
          <div className="flex gap-1.5 text-[11px] font-bold">
            {hud.blueBuffTimer > 0 && (
              <span className="rounded-full border border-sky-400 bg-sky-950/90 px-2.5 py-0.5 text-sky-300">
                Bùa Xanh {hud.blueBuffTimer}s
              </span>
            )}
            {hud.redBuffTimer > 0 && (
              <span className="rounded-full border border-rose-400 bg-rose-950/90 px-2.5 py-0.5 text-rose-300">
                Bùa Đỏ {hud.redBuffTimer}s
              </span>
            )}
            {hud.baronBuffTimer > 0 && (
              <span className="rounded-full border border-purple-400 bg-purple-950/90 px-2.5 py-0.5 text-purple-300">
                Bùa Baron {hud.baronBuffTimer}s
              </span>
            )}
            {(hud.blueDragons > 0 || hud.redDragons > 0) && (
              <span className="rounded-full border border-[#c89b3c] bg-[#0a1428]/95 px-2.5 py-0.5 text-[#c89b3c]">
                Rồng: {hud.blueDragons} - {hud.redDragons}
              </span>
            )}
          </div>
        )}
        {hud.inEnemyTurretRange && hud.alive && (
          <div className="animate-pulse rounded-full border border-rose-400 bg-rose-950/90 px-4 py-1 text-xs font-bold text-rose-200 shadow-lg">
            ⚠ ĐANG TRONG TẦM BẮN TRỤ ĐỊCH!
          </div>
        )}
        {hud.inBush && (
          <div className="rounded-full border border-emerald-400/60 bg-emerald-950/90 px-3 py-0.5 text-xs font-semibold text-emerald-300">
            Đang ẩn thân trong bụi cỏ
          </div>
        )}
        {attackMoveActive && (
          <div className="rounded-full border border-rose-400/70 bg-rose-950/90 px-3 py-0.5 text-xs font-semibold text-rose-200">
            Tấn Công Di Chuyển: Nhấn chuột trái để tấn công
          </div>
        )}
        {hud.recallProgress > 0 && (
          <div className="w-60 overflow-hidden rounded-full border border-[#0ac8b9] bg-[#010a13]/95 p-0.5 shadow-lg">
            <div className="relative h-4 w-full overflow-hidden rounded-full bg-[#0a1428]">
              <div
                className="h-full bg-gradient-to-r from-[#0397ab] to-[#0ac8b9] transition-all duration-75"
                style={{ width: `${hud.recallProgress * 100}%` }}
              />
              <span className="absolute inset-0 flex items-center justify-center text-[10px] font-bold text-white">
                Đang Biến Về... {(8 * (1 - hud.recallProgress)).toFixed(1)}s
              </span>
            </div>
          </div>
        )}
      </div>

      {/* Bottom-Center 1:1 League of Legends Hextech Champion HUD */}
      <div className="pointer-events-auto absolute bottom-2.5 left-1/2 flex -translate-x-1/2 items-end gap-1.5">
        {/* Left Mini-Stats Panel + Circular Portrait w/ Curved XP Ring & Level Badge */}
        <div className="flex items-center gap-2.5 rounded-lg border-2 border-[#785a28] bg-[#010a13]/95 px-2.5 py-2 shadow-2xl">
          <div className="grid grid-cols-2 gap-x-2.5 gap-y-0.5 text-[10px] font-semibold whitespace-nowrap">
            <span className="whitespace-nowrap text-orange-300" title="Sức Mạnh Công Kích">
              ⚔ {hud.ad}
            </span>
            <span className="whitespace-nowrap text-sky-300" title="Sức Mạnh Phép Thuật">
              ✦ {hud.ap}
            </span>
            <span className="whitespace-nowrap text-amber-200" title="Giáp">
              🛡 {hud.armor}
            </span>
            <span className="whitespace-nowrap text-violet-300" title="Kháng Phép">
              ◈ {hud.mr}
            </span>
            <span className="whitespace-nowrap text-yellow-300" title="Tốc Độ Đánh">
              ⚡ {hud.attackSpeed.toFixed(2)}
            </span>
            <span className="whitespace-nowrap text-rose-300" title="Tỉ Lệ Chí Mạng">
              ✹ {Math.round(hud.critChance * 100)}%
            </span>
            <span className="whitespace-nowrap text-cyan-300" title="Điểm Hồi Kỹ Năng">
              ⏱ {hud.abilityHaste}
            </span>
            <span className="whitespace-nowrap text-emerald-300" title="Tốc Độ Di Chuyển">
              ➤ {hud.moveSpeed}
            </span>
          </div>

          {/* Champion Portrait + Curved XP Progress Arc + Level Badge */}
          <div className="relative flex h-[68px] w-[68px] items-center justify-center">
            <svg className="absolute inset-0 h-full w-full -rotate-90" viewBox="0 0 68 68">
              <circle cx="34" cy="34" r="31" fill="none" stroke="#1e2d44" strokeWidth="4" />
              <circle
                cx="34"
                cy="34"
                r="31"
                fill="none"
                stroke="#a855f7"
                strokeWidth="4"
                strokeDasharray={xpCirc}
                strokeDashoffset={xpCirc * (1 - xpPct)}
                strokeLinecap="round"
              />
            </svg>
            <div className="h-[56px] w-[56px] overflow-hidden rounded-full border-2 border-[#c89b3c] bg-[#0a1428]">
              <img
                src={getChampionCircleIconUrl(hud.championSlug)}
                alt={hud.championName}
                onError={(e) => { (e.currentTarget as HTMLImageElement).src = FALLBACK_ICONS.championCircle; }}
                className="h-full w-full object-cover"
              />
            </div>
            <span className="absolute -right-0.5 -bottom-0.5 flex h-6 w-6 items-center justify-center rounded-full border-2 border-[#c89b3c] bg-[#010a13] text-[11px] font-black text-[#f0e6d2]">
              {hud.level}
            </span>
          </div>
        </div>

        {/* Center Skill Bar (Passive + Q/W/E/R + D/F) + Horizontal HP & Resource Bars directly underneath */}
        <div className="flex flex-col gap-1.5 rounded-lg border-2 border-[#785a28] bg-[#010a13]/95 px-3 py-2 shadow-2xl">
          <div className="flex items-end gap-1.5">
            {/* Passive */}
            <div
              className="relative h-10 w-10 overflow-hidden rounded border border-[#785a28] bg-[#0a1428]"
              title={`Nội Tại — ${hud.passiveName}: ${hud.passiveDescription}`}
            >
              <img
                src={getSkillIconUrl(hud.championSlug, 'PASSIVE')}
                alt={hud.passiveName}
                onError={(e) => { (e.currentTarget as HTMLImageElement).src = FALLBACK_ICONS.skill; }}
                className="h-full w-full object-cover"
              />
              <span className="absolute right-0 bottom-0 rounded-tl bg-[#010a13]/85 px-1 text-[8px] font-black text-[#0ac8b9]">
                NT
              </span>
            </div>

            {/* Q W E R */}
            {SLOTS.map((slot) => {
              const skill = hud.skillsUi[slot];
              const cd = hud.skillCooldowns[slot];
              const rank = hud.skillRanks[slot];
              const isPending = pendingSkillSlot === slot;
              const canLevelUp =
                hud.skillPoints > 0 &&
                rank < skill.maxRank &&
                (slot !== 'R' || hud.level >= (rank === 0 ? 6 : rank === 1 ? 11 : 16));
              return (
                <div key={slot} className="relative flex flex-col items-center">
                  {canLevelUp && (
                    <button
                      type="button"
                      onClick={() => engineRef.current?.levelUpSkill(slot)}
                      title={`Nâng cấp chiêu ${slot}`}
                      className="mb-1 flex h-5 w-11 items-center justify-center rounded border border-[#f0e6d2] bg-[#c89b3c] text-xs font-black text-[#010a13] shadow hover:bg-[#e5ba5c]"
                    >
                      +
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => engineRef.current?.castSkill(slot)}
                    className={`relative h-12 w-12 overflow-hidden rounded border-2 transition ${
                      isPending
                        ? 'border-[#f0e6d2] ring-2 ring-[#c89b3c]/70'
                        : rank <= 0
                          ? 'border-[#1e2d44] bg-[#050d17] grayscale opacity-55'
                          : cd > 0
                            ? 'border-[#463714] bg-[#0a1428]'
                            : slot === 'R'
                              ? 'border-[#fbbf24] shadow-[0_0_10px_rgba(251,191,36,0.4)] hover:border-[#f0e6d2]'
                              : 'border-[#c89b3c] hover:border-[#f0e6d2]'
                    }`}
                    title={`${skill.name} (${slot}) — Tiêu hao: ${skill.cost}\n${skill.description}`}
                  >
                    <img
                      src={getSkillIconUrl(hud.championSlug, slot)}
                      alt={skill.name}
                      onError={(e) => { (e.currentTarget as HTMLImageElement).src = FALLBACK_ICONS.skill; }}
                      className={`h-full w-full object-cover ${cd > 0 ? 'brightness-50' : ''}`}
                    />
                    <span className="absolute bottom-0 left-0 rounded-tr bg-[#010a13]/85 px-1 text-[9px] font-black text-[#f0e6d2]">
                      {slot}
                    </span>
                    {skill.cost > 0 && (
                      <span className="absolute top-0 right-0 rounded-bl bg-[#010a13]/80 px-1 text-[8px] font-bold text-sky-300">
                        {skill.cost}
                      </span>
                    )}
                    {cd > 0 && (
                      <div className="absolute inset-0 flex items-center justify-center bg-[#010a13]/70 text-sm font-black text-[#f0e6d2] drop-shadow">
                        {cd.toFixed(1)}
                      </div>
                    )}
                  </button>
                  <div className="mt-1 flex gap-0.5">
                    {Array.from({ length: skill.maxRank }).map((_, idx) => (
                      <span
                        key={idx}
                        className={`h-1.5 w-1.5 rounded-full ${idx < rank ? 'bg-[#c89b3c]' : 'bg-[#1e2d44]'}`}
                      />
                    ))}
                  </div>
                </div>
              );
            })}

            {/* Summoner Spells D / F */}
            <div className="ml-1 flex flex-col gap-1">
              {([0, 1] as const).map((idx) => {
                const cd = hud.summonerCooldowns[idx];
                const keyLabel = idx === 0 ? 'D' : 'F';
                const spId = hud.summonerSpells[idx];
                const sp = SUMMONER_VI[spId];
                return (
                  <button
                    key={keyLabel}
                    type="button"
                    onClick={() => engineRef.current?.castSummoner(idx)}
                    className="relative h-8 w-8 overflow-hidden rounded border border-[#c89b3c] bg-[#0a1428] hover:border-[#f0e6d2]"
                    title={`${sp?.name ?? spId} (${keyLabel}): ${sp?.desc ?? ''}`}
                  >
                    <img
                      src={getSpellIconUrl(spId)}
                      alt={sp?.name ?? spId}
                      onError={(e) => { (e.currentTarget as HTMLImageElement).src = FALLBACK_ICONS.spell; }}
                      className={`h-full w-full object-cover ${cd > 0 ? 'brightness-50' : ''}`}
                    />
                    <span className="absolute right-0 bottom-0 rounded-tl bg-[#010a13]/85 px-1 text-[8px] font-black text-[#f0e6d2]">
                      {keyLabel}
                    </span>
                    {cd > 0 && (
                      <span className="absolute inset-0 flex items-center justify-center bg-[#010a13]/75 text-[10px] font-black text-white">
                        {Math.ceil(cd)}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Horizontal HP + Resource Bars */}
          <div className="flex flex-col gap-1">
            <div className="relative h-4 w-full overflow-hidden rounded-xs border border-[#463714] bg-[#09131d]">
              <div
                className="h-full bg-gradient-to-r from-[#15803d] to-[#22c55e] transition-all duration-75"
                style={{ width: `${hpPct}%` }}
              />
              {shieldPct > 0 && (
                <div
                  className="absolute top-0 h-full bg-slate-100/90"
                  style={{ left: `${hpPct}%`, width: `${shieldPct}%` }}
                />
              )}
              <span className="absolute inset-0 flex items-center justify-center text-[10px] font-black text-white drop-shadow">
                {hud.hp} / {hud.maxHp} {hud.shield > 0 ? `(+${hud.shield})` : ''}
              </span>
            </div>
            {hud.resourceType !== 'NONE' && (
              <div className="relative h-3.5 w-full overflow-hidden rounded-xs border border-[#463714] bg-[#09131d]">
                <div
                  className={`h-full transition-all duration-75 ${
                    hud.resourceType === 'ENERGY'
                      ? 'bg-gradient-to-r from-amber-600 to-yellow-400'
                      : 'bg-gradient-to-r from-blue-700 to-sky-400'
                  }`}
                  style={{ width: `${manaPct}%` }}
                />
                <span className="absolute inset-0 flex items-center justify-center text-[10px] font-bold text-white drop-shadow">
                  {hud.mana} / {hud.maxMana}
                </span>
              </div>
            )}
          </div>
        </div>

        {/* Right 6 Item Slots (Real Icons!) + Ward (4) + Recall (B) + Gold (Shop P) */}
        <div className="flex flex-col gap-1.5 rounded-lg border-2 border-[#785a28] bg-[#010a13]/95 p-2 shadow-2xl">
          <div className="flex items-center gap-1.5">
            <div className="grid grid-cols-3 gap-1">
              {[1, 2, 3, 5, 6, 7].map((slotKey, idx) => {
                const itemId = hud.ownedItemIds[idx];
                const item = itemId ? gameConfig?.items.find((i) => i.id === itemId) : null;
                return (
                  <button
                    key={slotKey}
                    type="button"
                    onClick={() => item && engineRef.current?.useItem(idx)}
                    title={item ? `${item.name} (Phím ${slotKey})\n${item.description}` : `Ô trang bị ${slotKey}`}
                    className="relative flex h-9 w-9 items-center justify-center overflow-hidden rounded border border-[#463714] bg-[#0a1428] hover:border-[#c89b3c]"
                  >
                    {item ? (
                      <img src={getItemIconUrl(item.slug)} alt={item.name} className="h-full w-full object-contain" />
                    ) : (
                      <span className="text-[10px] text-[#5b5a56]">{slotKey}</span>
                    )}
                  </button>
                );
              })}
            </div>
            <div className="flex flex-col gap-1">
              <button
                type="button"
                onClick={() => engineRef.current?.placeWard()}
                className="relative flex h-9 w-9 items-center justify-center overflow-hidden rounded border border-[#785a28] bg-[#0a1428] hover:border-[#c89b3c]"
                title="Cắm Mắt Vật Tổ (Phím 4)"
              >
                <img src={getItemIconUrl('ward-totem')} alt="Mắt" className="h-full w-full object-contain" />
                <span className="absolute right-0.5 bottom-0 text-[9px] font-black text-white drop-shadow">4</span>
                {hud.wardCd > 0 && (
                  <span className="absolute inset-0 flex items-center justify-center bg-[#010a13]/85 text-[10px] font-bold text-white">
                    {Math.ceil(hud.wardCd)}
                  </span>
                )}
              </button>
              <button
                type="button"
                onClick={() => engineRef.current?.startRecall()}
                className="flex h-9 w-9 items-center justify-center rounded border border-[#0ac8b9]/60 bg-[#0c2733] text-xs font-black text-[#0ac8b9] hover:bg-[#133b4d]"
                title="Biến Về Bệ Đá Cổ (Phím B)"
              >
                B
              </button>
            </div>
          </div>
          <button
            type="button"
            onClick={() => toggleShop(true)}
            className="flex items-center justify-center gap-1 rounded border border-[#785a28] bg-gradient-to-b from-[#1e2328] to-[#0a1428] py-1 text-xs font-black text-[#c89b3c] hover:border-[#c89b3c]"
            title="Mở Cửa Hàng Trang Bị (Phím P)"
          >
            🪙 {Math.floor(hud.gold)} Vàng (P)
          </button>
        </div>
      </div>

      {/* Bottom-Right Interactive Minimap + 4 Allied Portraits with Ult-Ready Green Dot */}
      <div className="pointer-events-auto absolute right-3 bottom-2.5 flex flex-col items-end gap-1.5">
        {hud.allies.length > 0 && (
          <div className="flex gap-1.5">
            {hud.allies.slice(0, 4).map((ally) => {
              const aHpPct = Math.max(0, Math.min(100, (ally.hp / ally.maxHp) * 100));
              return (
                <div
                  key={ally.id}
                  title={`${ally.name} (Cấp ${ally.level}) — ${ally.ultReady ? 'Chiêu cuối sẵn sàng' : 'Chiêu cuối đang hồi'}`}
                  className="relative flex flex-col items-center rounded border border-[#785a28] bg-[#010a13]/95 p-0.5 shadow-lg"
                >
                  <div className="relative h-9 w-9 overflow-hidden rounded-full border border-[#c89b3c] bg-[#0a1428]">
                    <img
                      src={getChampionCircleIconUrl(ally.slug)}
                      alt={ally.name}
                      onError={(e) => { (e.currentTarget as HTMLImageElement).src = FALLBACK_ICONS.championCircle; }}
                      className={`h-full w-full object-cover ${ally.alive ? '' : 'grayscale opacity-50'}`}
                    />
                    {!ally.alive && (
                      <span className="absolute inset-0 flex items-center justify-center bg-black/60 text-[10px] font-black text-rose-300">
                        {ally.respawnTimer}
                      </span>
                    )}
                  </div>
                  {/* Green Dot when Ultimate R is ready */}
                  <span
                    className={`absolute top-0.5 right-0.5 h-2.5 w-2.5 rounded-full border border-[#010a13] ${
                      ally.ultReady ? 'bg-emerald-400 shadow-[0_0_6px_#4ade80]' : 'bg-slate-600'
                    }`}
                  />
                  <div className="mt-0.5 h-1 w-9 overflow-hidden rounded bg-[#09131d]">
                    <div className="h-full bg-emerald-400" style={{ width: `${aHpPct}%` }} />
                  </div>
                </div>
              );
            })}
          </div>
        )}
        <div className="rounded border-2 border-[#785a28] bg-[#010a13] p-0.5 shadow-2xl">
          <Minimap engineRef={engineRef} sizePx={184} />
        </div>
      </div>
    </div>
  );
}
