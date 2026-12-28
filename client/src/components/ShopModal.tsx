import type React from 'react';
import { useMemo, useState } from 'react';
import {
  FALLBACK_ICONS,
  ITEM_TIER_VI,
  RECOMMENDED_BUILDS,
  ROLE_VI,
  STAT_VI,
  computeCombineCost,
  getItemIconUrl,
  type ItemConfig,
  type ItemTier,
} from '@moba/shared';
import { useGameStore } from '../store/useGameStore.ts';
import type { MobaEngine } from '../game/MobaEngine.ts';

interface ShopModalProps {
  engineRef: React.RefObject<MobaEngine | null>;
}

const TIERS: Array<{ id: 'ALL' | ItemTier; label: string }> = [
  { id: 'ALL', label: 'Tất Cả' },
  { id: 'BASIC', label: 'Cơ Bản' },
  { id: 'EPIC', label: 'Cao Cấp' },
  { id: 'LEGENDARY', label: 'Huyền Thoại' },
  { id: 'MYTHIC', label: 'Thần Thoại' },
  { id: 'CONSUMABLE', label: 'Tiêu Hao' },
];

export function ShopModal({ engineRef }: ShopModalProps) {
  const shopOpen = useGameStore((s) => s.shopOpen);
  const toggleShop = useGameStore((s) => s.toggleShop);
  const gameConfig = useGameStore((s) => s.gameConfig);
  const hud = useGameStore((s) => s.hud);

  const [shopTab, setShopTab] = useState<'RECOMMENDED' | 'ALL'>('RECOMMENDED');
  const [tier, setTier] = useState<'ALL' | ItemTier>('ALL');
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const items = gameConfig?.items ?? [];
  const itemMap = useMemo(() => new Map(items.map((it) => [it.id, it])), [items]);
  const itemBySlug = useMemo(() => new Map(items.map((it) => [it.slug, it])), [items]);

  const filtered = useMemo(
    () => items.filter((it) => it.tier !== 'TRINKET' && (tier === 'ALL' || it.tier === tier)),
    [items, tier],
  );

  const recBuild = RECOMMENDED_BUILDS[hud.championRole] ?? RECOMMENDED_BUILDS.FIGHTER;

  const selected: (ItemConfig & { id: string }) | null =
    (selectedId ? itemMap.get(selectedId) : null) ??
    itemBySlug.get(recBuild.core[0]?.slug ?? '') ??
    filtered[0] ??
    null;

  if (!shopOpen) return null;

  const computeDisplayNetCost = (target: ItemConfig & { id: string }): number => {
    const remaining = new Set(hud.ownedItemIds.map((_, idx) => idx));
    const discount: number[] = [];
    const matchTree = (cid: string) => {
      for (const idx of remaining) {
        if (hud.ownedItemIds[idx] === cid) {
          remaining.delete(idx);
          const comp = itemMap.get(cid);
          if (comp) discount.push(comp.totalCost);
          return;
        }
      }
      const comp = itemMap.get(cid);
      if (comp) comp.recipeIds.forEach(matchTree);
    };
    target.recipeIds.forEach(matchTree);
    return computeCombineCost(target.totalCost, discount);
  };

  const netCost = selected ? computeDisplayNetCost(selected) : 0;

  const renderItemCard = (it: ItemConfig & { id: string }, tag?: string) => {
    const cost = computeDisplayNetCost(it);
    const canAfford = hud.gold >= cost;
    const owned = hud.ownedItemIds.includes(it.id);
    return (
      <button
        key={`${it.id}_${tag ?? ''}`}
        type="button"
        onClick={() => setSelectedId(it.id)}
        onDoubleClick={() => engineRef.current?.buyItem(it.id)}
        onContextMenu={(e) => {
          e.preventDefault();
          engineRef.current?.buyItem(it.id);
        }}
        title="Click trái để xem công thức · Chuột phải hoặc nháy đúp để mua nhanh"
        className={`flex items-center gap-2.5 rounded-lg border p-2 text-left transition ${
          selected?.id === it.id
            ? 'border-[#c89b3c] bg-[#16273d]'
            : 'border-[#24344c] bg-[#05101d] hover:border-[#785a28]'
        }`}
      >
        <div className="relative h-10 w-10 shrink-0 overflow-hidden rounded border border-[#785a28] bg-[#010a13]">
          <img
            src={getItemIconUrl(it.slug)}
            alt={it.name}
            onError={(e) => { (e.currentTarget as HTMLImageElement).src = FALLBACK_ICONS.item; }}
            className="h-full w-full object-contain"
          />
          {owned && (
            <span className="absolute right-0 bottom-0 rounded-tl bg-emerald-600 px-1 text-[8px] font-black text-white">
              ✓
            </span>
          )}
        </div>
        <div className="min-w-0 flex-1">
          <div className="truncate text-xs font-bold text-[#f0e6d2]">{it.name}</div>
          <div className="flex items-center gap-1.5">
            <span className={`text-[11px] font-bold ${canAfford ? 'text-[#c89b3c]' : 'text-rose-400'}`}>
              {cost} Vàng
            </span>
            {cost < it.totalCost && <span className="text-[10px] text-[#5b5a56] line-through">{it.totalCost}</span>}
          </div>
          {tag && (
            <span className="mt-0.5 inline-block rounded bg-[#0c2733] px-1.5 py-0.5 text-[9px] font-semibold text-[#0ac8b9]">
              {tag}
            </span>
          )}
        </div>
      </button>
    );
  };

  return (
    <div className="fixed inset-0 z-40 flex items-center justify-center bg-[#010a13]/80 p-4 backdrop-blur-xs">
      <div className="flex h-[610px] w-[880px] max-w-full flex-col overflow-hidden rounded-xl border-2 border-[#785a28] bg-[#0a1428] text-[#f0e6d2] shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-[#463714] bg-[#010a13] px-5 py-3">
          <div className="flex items-center gap-3">
            <h2 className="text-base font-black tracking-wider text-[#c89b3c] uppercase">Cửa Hàng Trang Bị</h2>
            <span className="rounded border border-[#785a28] bg-[#0a1428] px-3 py-0.5 text-xs font-bold text-[#c89b3c]">
              🪙 {Math.floor(hud.gold)} Vàng
            </span>
            <span className="text-[11px] text-[#a09b8c]">
              Vai trò: <strong className="text-[#0ac8b9]">{ROLE_VI[hud.championRole]}</strong>
            </span>
          </div>
          <button
            type="button"
            onClick={() => toggleShop(false)}
            className="rounded border border-[#463714] bg-[#0a1428] px-3 py-1 text-xs font-bold text-[#cdbe91] hover:border-[#c89b3c]"
          >
            Đóng (P)
          </button>
        </div>

        {/* Main Shop Tabs: Trang Bị Đề Xuất vs Tất Cả Trang Bị */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#463714] bg-[#05101d] px-5 py-2 text-xs">
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => setShopTab('RECOMMENDED')}
              className={`rounded border px-3.5 py-1.5 font-black uppercase transition ${
                shopTab === 'RECOMMENDED'
                  ? 'border-[#c89b3c] bg-[#16273d] text-[#f0e6d2]'
                  : 'border-[#1e2d44] bg-[#010a13] text-[#a09b8c] hover:text-[#f0e6d2]'
              }`}
            >
              ★ Trang Bị Đề Xuất
            </button>
            <button
              type="button"
              onClick={() => setShopTab('ALL')}
              className={`rounded border px-3.5 py-1.5 font-black uppercase transition ${
                shopTab === 'ALL'
                  ? 'border-[#c89b3c] bg-[#16273d] text-[#f0e6d2]'
                  : 'border-[#1e2d44] bg-[#010a13] text-[#a09b8c] hover:text-[#f0e6d2]'
              }`}
            >
              Tất Cả Trang Bị
            </button>
          </div>

          {shopTab === 'ALL' && (
            <div className="flex flex-wrap gap-1">
              {TIERS.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setTier(t.id)}
                  className={`rounded border px-2 py-1 text-[11px] font-bold transition ${
                    tier === t.id
                      ? 'border-[#c89b3c] bg-[#1e2d44] text-[#f0e6d2]'
                      : 'border-[#1e2d44] bg-[#010a13] text-[#a09b8c]'
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Body */}
        <div className="grid min-h-0 flex-1 grid-cols-12">
          <div className="col-span-7 overflow-y-auto border-r border-[#463714] p-4">
            {shopTab === 'RECOMMENDED' ? (
              <div className="space-y-4">
                {(
                  [
                    ['1. Khởi Đầu', recBuild.starter],
                    ['2. Giày', recBuild.boots],
                    ['3. Trang Bị Cốt Lõi', recBuild.core],
                    ['4. Trang Bị Tình Huống', recBuild.situational],
                  ] as const
                ).map(([groupTitle, entries]) => (
                  <div key={groupTitle}>
                    <div className="mb-1.5 text-[11px] font-black tracking-wider text-[#c89b3c] uppercase">
                      {groupTitle}
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      {entries.map((entry) => {
                        const it = itemBySlug.get(entry.slug);
                        return it ? renderItemCard(it, entry.tag) : null;
                      })}
                    </div>
                  </div>
                ))}
              </div>
            ) : filtered.length === 0 ? (
              <p className="text-xs text-[#a09b8c]">Chưa tải được danh sách trang bị từ Máy Chủ.</p>
            ) : (
              <div className="grid grid-cols-2 gap-2">{filtered.map((it) => renderItemCard(it))}</div>
            )}
          </div>

          {/* Right Inspector & Recipe Tree */}
          <div className="col-span-5 flex flex-col justify-between bg-[#06111f] p-4 text-xs">
            {selected ? (
              <div className="space-y-3 overflow-y-auto">
                <div className="flex items-start gap-3">
                  <img
                    src={getItemIconUrl(selected.slug)}
                    alt={selected.name}
                    onError={(e) => { (e.currentTarget as HTMLImageElement).src = FALLBACK_ICONS.item; }}
                    className="h-14 w-14 shrink-0 rounded-lg border-2 border-[#c89b3c] bg-[#010a13] p-0.5"
                  />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="text-sm font-black text-[#f0e6d2]">{selected.name}</h3>
                      <span className="rounded border border-[#463714] bg-[#010a13] px-1.5 py-0.5 text-[10px] text-[#c89b3c]">
                        {ITEM_TIER_VI[selected.tier]}
                      </span>
                    </div>
                    <p className="mt-1 text-[11px] text-[#a09b8c]">{selected.description}</p>
                  </div>
                </div>

                {/* Stats in Vietnamese */}
                {(() => {
                  const statRows = Object.entries(selected.stats).filter(([, v]) => Boolean(v));
                  const hasActive = Boolean(selected.activeEffects?.length);
                  return (
                    <div className="space-y-1 rounded-lg border border-[#24344c] bg-[#0a1428] p-3">
                      <div className="text-[11px] font-bold text-[#c89b3c]">
                        {statRows.length > 0 ? 'Chỉ Số Cộng Thêm' : 'Hiệu Ứng Kích Hoạt'}
                      </div>
                      {statRows.length > 0 ? (
                        <div className="grid grid-cols-1 gap-1 text-[11px] text-emerald-300">
                          {statRows.map(([k, v]) => {
                            const isPct = typeof v === 'number' && v > 0 && v < 1;
                            const rawLabel = STAT_VI[k] ?? k;
                            const cleanLabel = isPct ? rawLabel.replace(/^%\s*/, '') : rawLabel;
                            return (
                              <div key={k}>
                                +{isPct ? `${Math.round(v * 100)}%` : v} {cleanLabel}
                              </div>
                            );
                          })}
                        </div>
                      ) : (
                        <div className="text-[11px] text-emerald-300">
                          {hasActive ? selected.description : 'Nhấn phím ô đồ tương ứng để kích hoạt.'}
                        </div>
                      )}
                      {selected.uniquePassiveName && (
                        <div className="pt-1 text-[11px] text-[#c89b3c]">
                          ★ Nội Tại Duy Nhất: <strong>{selected.uniquePassiveName}</strong>
                        </div>
                      )}
                    </div>
                  );
                })()}

                {/* Recipe Tree with Icons & Right-Click Quick Buy */}
                {selected.recipeIds.length > 0 && (
                  <div className="rounded-lg border border-[#24344c] bg-[#0a1428] p-3">
                    <div className="mb-2 flex items-center justify-between">
                      <span className="text-[11px] font-bold text-[#c89b3c]">Cây Công Thức Ghép</span>
                      <span className="text-[10px] text-[#a09b8c]">Chuột phải để mua mảnh</span>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {selected.recipeIds.map((cid, idx) => {
                        const comp = itemMap.get(cid);
                        if (!comp) return null;
                        const owned = hud.ownedItemIds.includes(cid);
                        return (
                          <button
                            key={`${cid}_${idx}`}
                            type="button"
                            onClick={() => setSelectedId(cid)}
                            onContextMenu={(e) => {
                              e.preventDefault();
                              engineRef.current?.buyItem(cid);
                            }}
                            className={`flex items-center gap-1.5 rounded border px-2 py-1 text-[11px] ${
                              owned
                                ? 'border-emerald-400 bg-emerald-950/60 text-emerald-200'
                                : 'border-[#463714] bg-[#010a13] text-[#f0e6d2] hover:border-[#c89b3c]'
                            }`}
                          >
                            <img src={getItemIconUrl(comp.slug)} alt={comp.name} className="h-5 w-5 rounded" />
                            <span>
                              {owned ? '✓ ' : ''}
                              {comp.name} ({comp.totalCost} Vàng)
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            ) : (
              <div className="text-[#a09b8c]">Chọn một trang bị để xem chi tiết.</div>
            )}

            {selected && (
              <button
                type="button"
                disabled={hud.gold < netCost}
                onClick={() => engineRef.current?.buyItem(selected.id)}
                className="mt-3 w-full rounded border-2 border-[#c89b3c] bg-gradient-to-b from-[#173a54] to-[#0a1e2e] py-2.5 text-xs font-black tracking-wider text-[#f0e6d2] uppercase shadow-lg transition hover:border-[#f0e6d2] disabled:cursor-not-allowed disabled:border-[#24344c] disabled:from-[#0a1428] disabled:to-[#0a1428] disabled:text-[#5b5a56]"
              >
                MUA {selected.name.toUpperCase()} — {netCost} VÀNG
              </button>
            )}
          </div>
        </div>

        {/* Owned 6-Slot Inventory Strip with Real Item Icons */}
        <div className="flex items-center justify-between border-t border-[#463714] bg-[#010a13] px-5 py-2.5 text-xs">
          <div className="flex items-center gap-2">
            <span className="font-bold text-[#a09b8c]">Túi Đồ (6 Ô):</span>
            {Array.from({ length: 6 }).map((_, idx) => {
              const id = hud.ownedItemIds[idx];
              const item = id ? itemMap.get(id) : null;
              return (
                <button
                  key={idx}
                  type="button"
                  onClick={() => item && engineRef.current?.sellItem(idx)}
                  title={item ? `${item.name} — Click để bán (+${Math.floor(item.totalCost * 0.7)} Vàng)` : `Ô trống ${idx + 1}`}
                  className="flex h-10 w-10 items-center justify-center overflow-hidden rounded border border-[#463714] bg-[#0a1428] hover:border-[#c89b3c]"
                >
                  {item ? (
                    <img src={getItemIconUrl(item.slug)} alt={item.name} className="h-full w-full object-contain" />
                  ) : (
                    <span className="text-[10px] text-[#5b5a56]">{idx + 1}</span>
                  )}
                </button>
              );
            })}
          </div>
          <span className="text-[11px] text-[#a09b8c]">
            Chuột phải để mua nhanh · Click đồ trong túi để bán (70%) · Cần đứng tại Bệ Đá Cổ
          </span>
        </div>
      </div>
    </div>
  );
}
