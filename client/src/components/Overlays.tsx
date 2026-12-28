import type React from 'react';
import { useEffect, useState } from 'react';
import {
  FALLBACK_ICONS,
  SUMMONER_VI,
  getChampionCircleIconUrl,
  getItemIconUrl,
  getSpellIconUrl,
  type GraphicsPreset,
} from '@moba/shared';
import { useGameStore } from '../store/useGameStore.ts';
import { useAppStore } from '../store/useAppStore.ts';
import type { MobaEngine } from '../game/MobaEngine.ts';
import { sfx } from '../game/audio.ts';
import { ShopModal } from './ShopModal.tsx';

interface OverlaysProps {
  engineRef: React.RefObject<MobaEngine | null>;
}

const TEXT_COLORS = {
  PHYSICAL: 'text-orange-400',
  MAGIC: 'text-sky-400',
  TRUE: 'text-white',
  CRIT: 'text-rose-400 text-lg font-black',
  HEAL: 'text-emerald-400',
  SHIELD: 'text-indigo-200',
};

const ICON_GLYPH: Record<string, string> = {
  SWORD: '⚔',
  TURRET: '🏰',
  INHIB: '💎',
  DRAGON: '🐉',
  BARON: '👾',
  MINION: '🛡',
};

export function Overlays({ engineRef }: OverlaysProps) {
  const floatingTexts = useGameStore((s) => s.floatingTexts);
  const announcerQueue = useGameStore((s) => s.announcerQueue);
  const shiftAnnouncerBanner = useGameStore((s) => s.shiftAnnouncerBanner);
  const killFeed = useGameStore((s) => s.killFeed);
  const settingsOpen = useGameStore((s) => s.settingsOpen);
  const scoreboardOpen = useGameStore((s) => s.scoreboardOpen);
  const controlMode = useGameStore((s) => s.controlMode);
  const castMode = useGameStore((s) => s.castMode);
  const graphicsPreset = useGameStore((s) => s.graphicsPreset);
  const sfxVolume = useGameStore((s) => s.sfxVolume);
  const sfxMuted = useGameStore((s) => s.sfxMuted);
  const cameraLocked = useGameStore((s) => s.cameraLocked);
  const hud = useGameStore((s) => s.hud);
  const gameConfig = useGameStore((s) => s.gameConfig);

  const setControlMode = useGameStore((s) => s.setControlMode);
  const setCastMode = useGameStore((s) => s.setCastMode);
  const setGraphicsPreset = useGameStore((s) => s.setGraphicsPreset);
  const setSfxVolume = useGameStore((s) => s.setSfxVolume);
  const setSfxMuted = useGameStore((s) => s.setSfxMuted);
  const setCameraLocked = useGameStore((s) => s.setCameraLocked);
  const toggleSettings = useGameStore((s) => s.toggleSettings);

  const inGameChat = useAppStore((s) => s.inGameChat);
  const chatInputOpen = useAppStore((s) => s.chatInputOpen);
  const setChatInputOpen = useAppStore((s) => s.setChatInputOpen);
  const matchSummary = useAppStore((s) => s.matchSummary);
  const enterHub = useAppStore((s) => s.enterHub);
  const user = useAppStore((s) => s.user);
  const [chatText, setChatText] = useState('');
  const [chatChannel, setChatChannel] = useState<'TEAM' | 'ALL'>('TEAM');

  const currentBanner = announcerQueue[0] ?? null;

  // Auto-advance top-center Announcer Banner queue (2.8s each)
  useEffect(() => {
    if (!currentBanner) return;
    const t = window.setTimeout(() => shiftAnnouncerBanner(), 2800);
    return () => window.clearTimeout(t);
  }, [currentBanner?.id, shiftAnnouncerBanner]);

  const onPresetChange = (preset: GraphicsPreset) => {
    setGraphicsPreset(preset);
    engineRef.current?.applyGraphicsPreset(preset);
  };

  const itemById = new Map((gameConfig?.items ?? []).map((i) => [i.id, i]));

  return (
    <>
      {/* Floating Combat Text Layer */}
      <div className="pointer-events-none fixed inset-0 z-20 overflow-hidden">
        {floatingTexts.map((ft) => (
          <div
            key={ft.id}
            style={{ left: ft.x, top: ft.y }}
            className={`absolute -translate-x-1/2 -translate-y-full animate-bounce text-sm font-extrabold drop-shadow-[0_2px_2px_rgba(0,0,0,0.9)] ${TEXT_COLORS[ft.kind]}`}
          >
            {ft.kind === 'CRIT' ? `💥 ${ft.text}!` : ft.text}
          </div>
        ))}
      </div>

      {/* 1:1 LoL Top-Center Announcer Banner (Killer Avatar -> Icon -> Victim Avatar) */}
      {currentBanner && (
        <div
          key={currentBanner.id}
          className="pointer-events-none fixed top-14 left-1/2 z-30 -translate-x-1/2"
        >
          <div
            className={`flex items-center gap-3 rounded-xl border-2 px-5 py-2.5 shadow-[0_8px_30px_rgba(0,0,0,0.85)] backdrop-blur ${
              currentBanner.killerTeam === 'BLUE'
                ? 'border-sky-400 bg-gradient-to-r from-[#071c33]/95 via-[#0a1428]/95 to-[#071c33]/95'
                : currentBanner.killerTeam === 'RED'
                  ? 'border-rose-500 bg-gradient-to-r from-[#2c0a14]/95 via-[#0a1428]/95 to-[#2c0a14]/95'
                  : 'border-[#c89b3c] bg-[#0a1428]/95'
            }`}
          >
            {currentBanner.killerSlug && (
              <div
                className={`h-12 w-12 shrink-0 overflow-hidden rounded-full border-2 bg-[#010a13] ${
                  currentBanner.killerTeam === 'BLUE' ? 'border-sky-400' : 'border-rose-500'
                }`}
              >
                <img
                  src={getChampionCircleIconUrl(currentBanner.killerSlug)}
                  alt={currentBanner.killerName ?? ''}
                  onError={(e) => { (e.currentTarget as HTMLImageElement).src = FALLBACK_ICONS.championCircle; }}
                  className="h-full w-full object-cover"
                />
              </div>
            )}

            <div className="text-center">
              <div className="flex items-center justify-center gap-2 text-base font-black tracking-wider text-[#f0e6d2] uppercase">
                <span className="text-[#c89b3c]">{ICON_GLYPH[currentBanner.iconKind ?? 'SWORD']}</span>
                <span>{currentBanner.headline}</span>
              </div>
              {currentBanner.subtitle && (
                <div className="mt-0.5 text-[11px] font-semibold text-[#cdbe91]">{currentBanner.subtitle}</div>
              )}
            </div>

            {currentBanner.victimSlug && (
              <div
                className={`h-12 w-12 shrink-0 overflow-hidden rounded-full border-2 bg-[#010a13] ${
                  currentBanner.victimTeam === 'BLUE' ? 'border-sky-400' : 'border-rose-500'
                }`}
              >
                <img
                  src={getChampionCircleIconUrl(currentBanner.victimSlug)}
                  alt={currentBanner.victimName ?? ''}
                  onError={(e) => { (e.currentTarget as HTMLImageElement).src = FALLBACK_ICONS.championCircle; }}
                  className="h-full w-full object-cover grayscale-[25%]"
                />
              </div>
            )}
          </div>
        </div>
      )}

      {/* 1:1 LoL Right-Side Kill Feed Stack (Max 5 rows, auto-fades after 6s) */}
      {killFeed.length > 0 && (
        <div className="pointer-events-none fixed top-14 right-3 z-25 flex flex-col items-end gap-1.5">
          {killFeed.map(({ id, event }) => (
            <div
              key={id}
              className={`flex w-fit items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11px] shadow-lg backdrop-blur ${
                event.killerTeam === 'BLUE'
                  ? 'border-sky-400/70 bg-[#07182a]/92'
                  : 'border-rose-500/70 bg-[#240911]/92'
              }`}
            >
              {event.assistSlugs && event.assistSlugs.length > 0 && (
                <div className="flex -space-x-1">
                  {event.assistSlugs.slice(0, 3).map((slug, idx) => (
                    <img
                      key={`${slug}_${idx}`}
                      src={getChampionCircleIconUrl(slug)}
                      alt={slug}
                      className="h-4 w-4 rounded-full border border-[#c89b3c] object-cover"
                    />
                  ))}
                </div>
              )}
              {event.killerSlug ? (
                <>
                  <span className="font-bold text-[#f0e6d2]">{event.killerName}</span>
                  <img
                    src={getChampionCircleIconUrl(event.killerSlug)}
                    alt={event.killerName ?? ''}
                    className="h-6 w-6 rounded-full border-2 border-[#c89b3c] object-cover"
                  />
                </>
              ) : (
                <span className="font-bold text-[#cdbe91]">Trụ</span>
              )}
              <span className="font-black text-[#c89b3c]">{ICON_GLYPH[event.iconKind ?? 'SWORD']}</span>
              {event.victimSlug ? (
                <>
                  <img
                    src={getChampionCircleIconUrl(event.victimSlug)}
                    alt={event.victimName ?? ''}
                    className="h-6 w-6 rounded-full border-2 border-rose-500 object-cover"
                  />
                  <span className="font-bold text-[#f0e6d2]">{event.victimName}</span>
                </>
              ) : (
                <span className="truncate font-bold text-[#f0e6d2]">{event.headline}</span>
              )}
            </div>
          ))}
        </div>
      )}

      {/* 1:1 LoL 5v5 Tab Scoreboard Overlay */}
      {scoreboardOpen && (
        <div className="pointer-events-none fixed inset-0 z-30 flex items-center justify-center bg-[#010a13]/70 p-4 backdrop-blur-xs">
          <div className="w-[820px] max-w-full rounded-xl border-2 border-[#785a28] bg-[#0a1428]/96 p-5 text-[#f0e6d2] shadow-2xl">
            <div className="flex items-center justify-between border-b border-[#463714] pb-3">
              <span className="text-sm font-black text-sky-400">ĐỘI XANH · {hud.blueKills}</span>
              <h2 className="text-sm font-black tracking-[0.2em] text-[#c89b3c] uppercase">
                Bảng Điểm Trận Đấu
              </h2>
              <span className="text-sm font-black text-rose-400">{hud.redKills} · ĐỘI ĐỎ</span>
            </div>

            <div className="mt-3 grid grid-cols-1 gap-4 md:grid-cols-2">
              {(['BLUE', 'RED'] as const).map((team) => {
                const list = hud.scoreboard.filter((p) => p.team === team);
                return (
                  <div key={team} className="space-y-1.5">
                    {list.length === 0 && (
                      <div className="rounded border border-[#1e2d44] bg-[#010a13] p-3 text-xs text-[#a09b8c]">
                        Chưa có dữ liệu đội {team === 'BLUE' ? 'Xanh' : 'Đỏ'}.
                      </div>
                    )}
                    {list.map((p) => (
                      <div
                        key={p.id}
                        className={`flex items-center gap-2 rounded border px-2.5 py-1.5 text-xs ${
                          team === 'BLUE' ? 'border-sky-500/30 bg-[#07182a]' : 'border-rose-500/30 bg-[#1e0b12]'
                        }`}
                      >
                        <div className="relative h-9 w-9 shrink-0 overflow-hidden rounded-full border border-[#c89b3c]">
                          <img
                            src={getChampionCircleIconUrl(p.championSlug)}
                            alt={p.championName}
                            onError={(e) => { (e.currentTarget as HTMLImageElement).src = FALLBACK_ICONS.championCircle; }}
                            className={`h-full w-full object-cover ${p.alive ? '' : 'grayscale opacity-50'}`}
                          />
                          <span className="absolute right-0 bottom-0 rounded-tl bg-[#010a13] px-1 text-[9px] font-black text-[#c89b3c]">
                            {p.level}
                          </span>
                        </div>
                        <div className="flex shrink-0 flex-col gap-0.5">
                          <img
                            src={getSpellIconUrl(p.spell1)}
                            alt={SUMMONER_VI[p.spell1]?.name ?? p.spell1}
                            title={SUMMONER_VI[p.spell1]?.name}
                            className="h-4 w-4 rounded border border-[#785a28]"
                          />
                          <img
                            src={getSpellIconUrl(p.spell2)}
                            alt={SUMMONER_VI[p.spell2]?.name ?? p.spell2}
                            title={SUMMONER_VI[p.spell2]?.name}
                            className="h-4 w-4 rounded border border-[#785a28]"
                          />
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="truncate font-bold text-[#f0e6d2]">
                            {p.championName} <span className="font-normal text-[#a09b8c]">({p.name})</span>
                          </div>
                          <div className="flex items-center gap-2 text-[10px] text-[#cdbe91]">
                            <span>
                              {p.kills}/{p.deaths}/{p.assists}
                            </span>
                            <span>{p.cs} lính</span>
                            <span className="text-[#c89b3c]">{p.gold} Vàng</span>
                          </div>
                        </div>
                        <div className="flex gap-0.5">
                          {Array.from({ length: 6 }).map((_, i) => {
                            const it = p.items[i] ? itemById.get(p.items[i]) : null;
                            return (
                              <div
                                key={i}
                                className="h-6 w-6 overflow-hidden rounded border border-[#463714] bg-[#010a13]"
                              >
                                {it && (
                                  <img
                                    src={getItemIconUrl(it.slug)}
                                    alt={it.name}
                                    className="h-full w-full object-contain"
                                  />
                                )}
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    ))}
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* Full 1:1 Recommended & All-Items Shop Modal (P) */}
      <ShopModal engineRef={engineRef} />

      {/* In-Game Chat Box (Bottom-Left, Enter to type) */}
      <div className="pointer-events-none fixed bottom-36 left-4 z-25 w-80 text-xs">
        <div className="max-h-32 space-y-0.5 overflow-y-auto drop-shadow-[0_1px_2px_rgba(0,0,0,0.95)]">
          {inGameChat.slice(-8).map((m) => (
            <div key={m.id} className="rounded bg-[#010a13]/70 px-2 py-0.5">
              <span className={m.channel === 'ALL' ? 'font-bold text-[#c89b3c]' : 'font-bold text-sky-300'}>
                [{m.channel === 'ALL' ? 'Tất cả' : 'Đội'}] {m.from}:{' '}
              </span>
              <span className="text-[#f0e6d2]">{m.text}</span>
            </div>
          ))}
        </div>
        {chatInputOpen && (
          <form
            className="pointer-events-auto mt-1.5 flex gap-1 rounded border border-[#c89b3c] bg-[#010a13]/95 p-1 shadow-xl"
            onSubmit={(e) => {
              e.preventDefault();
              if (chatText.trim()) engineRef.current?.sendChat(chatChannel, chatText);
              setChatText('');
              setChatInputOpen(false);
            }}
          >
            <button
              type="button"
              onClick={() => setChatChannel((c) => (c === 'TEAM' ? 'ALL' : 'TEAM'))}
              className="rounded bg-[#1e2328] px-2 py-1 text-[10px] font-bold text-[#c89b3c]"
            >
              {chatChannel === 'TEAM' ? 'ĐỘI' : 'TẤT CẢ'}
            </button>
            <input
              autoFocus
              type="text"
              value={chatText}
              onChange={(e) => setChatText(e.target.value)}
              onKeyDown={(e) => {
                e.stopPropagation();
                if (e.key === 'Escape') setChatInputOpen(false);
              }}
              placeholder="Nhắn tin (Enter gửi, Esc đóng)..."
              className="min-w-0 flex-1 bg-transparent px-1.5 text-xs text-[#f0e6d2] outline-none"
            />
          </form>
        )}
      </div>

      {/* Post-Match CHIẾN THẮNG / THẤT BẠI Screen + Damage Chart */}
      {hud.winnerTeam && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#010a13]/90 p-4 backdrop-blur-sm">
          <div className="w-[660px] max-w-full rounded-2xl border-2 border-[#c89b3c] bg-[#0a1428] p-7 text-center text-[#f0e6d2] shadow-2xl">
            <h1
              className={`text-4xl font-black tracking-[0.2em] ${
                hud.winnerTeam === hud.myTeam ? 'text-sky-400' : 'text-rose-500'
              }`}
            >
              {hud.winnerTeam === hud.myTeam ? 'CHIẾN THẮNG' : 'THẤT BẠI'}
            </h1>
            <p className="mt-1 text-xs text-[#cdbe91]">
              Đội {hud.winnerTeam === 'BLUE' ? 'Xanh' : 'Đỏ'} đã phá hủy Nhà Chính đối phương! · Rồng: {hud.blueDragons} -{' '}
              {hud.redDragons}
            </p>

            {matchSummary.length > 0 && (
              <div className="mt-4 max-h-64 space-y-1.5 overflow-y-auto rounded-xl border border-[#463714] bg-[#010a13] p-3 text-left text-xs">
                <div className="mb-1 text-[11px] font-bold text-[#c89b3c] uppercase">
                  Biểu Đồ Sát Thương &amp; Thông Số Trận Đấu
                </div>
                {(() => {
                  const maxDmg = Math.max(100, ...matchSummary.map((r) => r.damageDealt));
                  return matchSummary.map((r) => (
                    <div key={r.id} className="space-y-1 rounded bg-[#0a1428] px-2.5 py-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <img
                            src={getChampionCircleIconUrl(r.championSlug)}
                            alt={r.championSlug}
                            className="h-6 w-6 rounded-full border border-[#c89b3c] object-cover"
                          />
                          <span className={r.team === 'BLUE' ? 'font-bold text-sky-300' : 'font-bold text-rose-300'}>
                            {r.name}
                          </span>
                        </div>
                        <span className="text-[#cdbe91]">
                          {r.kills}/{r.deaths}/{r.assists} · {r.cs} lính · {r.gold} Vàng ·{' '}
                          <strong className="text-[#c89b3c]">{r.damageDealt} sát thương</strong>
                        </span>
                      </div>
                      <div className="h-1.5 w-full overflow-hidden rounded bg-[#1e2d44]">
                        <div
                          className={r.team === 'BLUE' ? 'h-full bg-sky-400' : 'h-full bg-rose-400'}
                          style={{ width: `${Math.max(3, (r.damageDealt / maxDmg) * 100)}%` }}
                        />
                      </div>
                    </div>
                  ));
                })()}
              </div>
            )}

            <div className="mt-5 flex gap-3">
              {user && (
                <button
                  type="button"
                  onClick={enterHub}
                  className="flex-1 rounded border border-[#c89b3c] bg-[#142d46] py-2.5 text-sm font-black text-[#f0e6d2] hover:bg-[#1c3e5e]"
                >
                  VỀ SẢNH CHÍNH
                </button>
              )}
              <button
                type="button"
                onClick={() => window.location.reload()}
                className="flex-1 rounded border border-[#785a28] bg-[#1e2328] py-2.5 text-sm font-black text-[#c89b3c] hover:border-[#c89b3c]"
              >
                CHƠI LẠI
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Settings Modal (NO Champion Switcher — strictly removed per LoL rules!) */}
      {settingsOpen && (
        <div className="fixed inset-0 z-40 flex items-center justify-center bg-[#010a13]/80 backdrop-blur-xs">
          <div className="w-[430px] rounded-xl border-2 border-[#785a28] bg-[#0a1428] p-5 text-[#f0e6d2] shadow-2xl">
            <div className="flex items-center justify-between border-b border-[#463714] pb-3">
              <h2 className="text-base font-black text-[#c89b3c]">Cài Đặt Điều Khiển &amp; Đồ Họa</h2>
              <button
                type="button"
                onClick={() => toggleSettings(false)}
                className="rounded border border-[#463714] bg-[#010a13] px-2.5 py-1 text-xs text-[#a09b8c] hover:border-[#c89b3c]"
              >
                ✕
              </button>
            </div>

            <div className="mt-4 space-y-4 text-xs">
              <div>
                <div className="mb-1.5 font-semibold text-[#cdbe91]">Giao Diện &amp; Điều Khiển</div>
                <div className="grid grid-cols-2 gap-2">
                  {(['PC', 'MOBILE'] as const).map((m) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => setControlMode(m)}
                      className={`rounded border py-2 font-bold transition ${
                        controlMode === m
                          ? 'border-[#c89b3c] bg-[#16273d] text-[#f0e6d2]'
                          : 'border-[#24344c] bg-[#010a13] text-[#a09b8c]'
                      }`}
                    >
                      {m === 'PC' ? '🖥 Máy Tính (1:1 LMHT)' : '📱 Di Động (Tốc Chiến)'}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <div className="mb-1.5 font-semibold text-[#cdbe91]">Chế Độ Tung Chiêu (Máy Tính)</div>
                <div className="grid grid-cols-2 gap-2">
                  {(['QUICK', 'NORMAL'] as const).map((cm) => (
                    <button
                      key={cm}
                      type="button"
                      onClick={() => setCastMode(cm)}
                      className={`rounded border py-1.5 font-semibold ${
                        castMode === cm
                          ? 'border-[#0ac8b9] bg-[#0c2733] text-[#0ac8b9]'
                          : 'border-[#24344c] bg-[#010a13] text-[#a09b8c]'
                      }`}
                    >
                      {cm === 'QUICK' ? 'Dùng Nhanh' : 'Hiện Định Hướng'}
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex items-center justify-between">
                <span className="font-semibold text-[#cdbe91]">Khóa Camera Theo Tướng (Y)</span>
                <button
                  type="button"
                  onClick={() => setCameraLocked(!cameraLocked)}
                  className={`rounded border px-3 py-1 font-bold ${
                    cameraLocked
                      ? 'border-[#0ac8b9] bg-[#0c2733] text-[#0ac8b9]'
                      : 'border-[#463714] bg-[#010a13] text-[#a09b8c]'
                  }`}
                >
                  {cameraLocked ? 'Đang Khóa' : 'Tự Do (Đẩy Mép)'}
                </button>
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-[#cdbe91]">Âm Thanh Hiệu Ứng (SFX)</span>
                  <button
                    type="button"
                    onClick={() => {
                      const next = !sfxMuted;
                      setSfxMuted(next);
                      sfx.setMuted(next);
                      if (!next) sfx.play('ping');
                    }}
                    className={`rounded px-2.5 py-0.5 font-bold ${
                      sfxMuted ? 'bg-rose-900/60 text-rose-300' : 'bg-emerald-500/20 text-emerald-300'
                    }`}
                  >
                    {sfxMuted ? '🔇 Đang tắt' : `🔊 ${Math.round(sfxVolume * 100)}%`}
                  </button>
                </div>
                <input
                  type="range"
                  min={0}
                  max={100}
                  value={Math.round(sfxVolume * 100)}
                  onChange={(e) => {
                    const v = Number(e.target.value) / 100;
                    setSfxVolume(v);
                    sfx.setVolume(v);
                  }}
                  className="w-full accent-[#c89b3c]"
                />
              </div>

              <div>
                <div className="mb-1.5 font-semibold text-[#cdbe91]">Chất Lượng Đồ Họa</div>
                <div className="grid grid-cols-4 gap-1.5">
                  {([
                    ['LOW', 'Thấp'],
                    ['MEDIUM', 'Trung Bình'],
                    ['HIGH', 'Cao'],
                    ['ULTRA', 'Rất Cao'],
                  ] as const).map(([preset, label]) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => onPresetChange(preset)}
                      className={`rounded border py-1.5 font-bold ${
                        graphicsPreset === preset
                          ? 'border-emerald-400 bg-emerald-950/60 text-emerald-300'
                          : 'border-[#24344c] bg-[#010a13] text-[#a09b8c]'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>

              {user && (
                <div className="border-t border-[#463714] pt-3">
                  <button
                    type="button"
                    onClick={() => {
                      toggleSettings(false);
                      enterHub();
                    }}
                    className="w-full rounded border border-rose-500/60 bg-rose-950/60 py-2 font-bold text-rose-200 hover:bg-rose-900/70"
                  >
                    Thoát Trận Về Sảnh Chính
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </>
  );
}
