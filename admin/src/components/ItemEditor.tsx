import { useEffect, useState } from 'react';
import {
  ITEM_TIERS,
  ITEM_TIER_VI,
  effectNodeSchema,
  getItemIconUrl,
  itemConfigSchema,
  type ItemConfig,
  type PartialStatBlock,
} from '@moba/shared';
import { adminApi, type AdminItem } from '../api.ts';

const STAT_FIELDS: Array<[keyof PartialStatBlock, string]> = [
  ['hp', 'HP'],
  ['resource', 'Mana'],
  ['ad', 'AD'],
  ['ap', 'AP'],
  ['armor', 'Giáp'],
  ['mr', 'Kháng phép'],
  ['attackSpeed', 'Tốc đánh (0.25=25%)'],
  ['critChance', 'Chí mạng (0-1)'],
  ['critDamage', 'ST Chí mạng'],
  ['abilityHaste', 'Điểm hồi kỹ năng'],
  ['moveSpeed', 'Tốc chạy'],
  ['moveSpeedPercent', '% Tốc chạy'],
  ['lifesteal', 'Hút máu (0-1)'],
  ['omnivamp', 'Hút máu toàn phần'],
  ['armorPenFlat', 'Xuyên giáp phẳng'],
  ['armorPenPercent', '% Xuyên giáp'],
  ['magicPenFlat', 'Xuyên phép phẳng'],
  ['magicPenPercent', '% Xuyên phép'],
  ['tenacity', 'Kháng hiệu ứng'],
];

const NEW_ITEM: ItemConfig = {
  slug: 'new-item',
  name: 'New Relic',
  description: 'A forged artifact of the Aether Rift.',
  tier: 'LEGENDARY',
  totalCost: 2800,
  isPublished: true,
  stats: { ad: 50, hp: 250 },
  recipeIds: [],
  uniquePassiveName: null,
  passiveEffects: [],
  activeEffects: [],
  activeCooldown: 0,
  iconKey: 'sword',
  iconColor: '#f59e0b',
};

interface Props {
  items: AdminItem[];
  onChanged: () => Promise<void>;
  notify: (kind: 'ok' | 'err', text: string) => void;
}

export function ItemEditor({ items, onChanged, notify }: Props) {
  const [tierFilter, setTierFilter] = useState<string>('ALL');
  const [selectedId, setSelectedId] = useState<string | 'NEW'>(items[0]?.id ?? 'NEW');
  const [form, setForm] = useState<ItemConfig>(items[0] ?? NEW_ITEM);
  const [passiveJson, setPassiveJson] = useState('[]');
  const [activeJson, setActiveJson] = useState('[]');
  const [effectsErr, setEffectsErr] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const itemById = new Map(items.map((it) => [it.id, it]));

  function loadIntoForm(it: ItemConfig) {
    setForm(it);
    setPassiveJson(JSON.stringify(it.passiveEffects, null, 2));
    setActiveJson(JSON.stringify(it.activeEffects, null, 2));
    setEffectsErr(null);
  }

  useEffect(() => {
    if (selectedId === 'NEW') return;
    const found = items.find((i) => i.id === selectedId);
    if (found) loadIntoForm(found);
  }, [items, selectedId]);

  const filtered = items.filter((i) => tierFilter === 'ALL' || i.tier === tierFilter);
  const validation = itemConfigSchema.safeParse(form);

  const componentSum = form.recipeIds.reduce((sum, cid) => sum + (itemById.get(cid)?.totalCost ?? 0), 0);
  const combineCost = Math.max(0, form.totalCost - componentSum);

  function setStat(key: keyof PartialStatBlock, raw: string) {
    const val = Number(raw);
    const nextStats = { ...form.stats };
    if (!raw || !Number.isFinite(val) || val === 0) delete nextStats[key];
    else nextStats[key] = val;
    setForm({ ...form, stats: nextStats });
  }

  function addComponent(componentId: string) {
    if (!componentId || componentId === selectedId) return;
    setForm((p) => ({ ...p, recipeIds: [...p.recipeIds, componentId] }));
  }

  function removeComponentAt(index: number) {
    setForm((p) => ({ ...p, recipeIds: p.recipeIds.filter((_, i) => i !== index) }));
  }

  function editEffectsJson(which: 'passive' | 'active', raw: string) {
    if (which === 'passive') setPassiveJson(raw);
    else setActiveJson(raw);
    try {
      const arr = JSON.parse(raw);
      const checked = effectNodeSchema.array().safeParse(arr);
      if (!checked.success) {
        setEffectsErr(`${which}Effects: ${checked.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join(' · ')}`);
        return;
      }
      setEffectsErr(null);
      setForm((p) =>
        which === 'passive' ? { ...p, passiveEffects: checked.data } : { ...p, activeEffects: checked.data },
      );
    } catch (e) {
      setEffectsErr(`JSON lỗi (${which}): ${(e as Error).message}`);
    }
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    if (effectsErr || !validation.success) {
      notify('err', 'Trang bị có lỗi schema — vui lòng kiểm tra lại.');
      return;
    }
    setSaving(true);
    try {
      if (selectedId === 'NEW') {
        const { item } = await adminApi.createItem(validation.data);
        setSelectedId(item.id);
        notify('ok', `Đã tạo trang bị "${item.name}".`);
      } else {
        const { item } = await adminApi.updateItem(selectedId, validation.data);
        notify('ok', `Đã lưu trang bị "${item.name}".`);
      }
      await onChanged();
    } catch (err) {
      notify('err', (err as Error).message);
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete() {
    if (selectedId === 'NEW') return;
    if (!window.confirm(`Xóa trang bị "${form.name}"? Trang bị này cũng sẽ được gỡ khỏi các công thức ghép cha.`)) return;
    setSaving(true);
    try {
      await adminApi.deleteItem(selectedId);
      setSelectedId('NEW');
      loadIntoForm(NEW_ITEM);
      notify('ok', `Đã xóa trang bị "${form.name}".`);
      await onChanged();
    } catch (err) {
      notify('err', (err as Error).message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="grid grid-cols-1 gap-5 lg:grid-cols-[310px_1fr]">
      {/* Sidebar */}
      <aside className="flex flex-col gap-3 rounded-xl border border-slate-800 bg-slate-900/70 p-4">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-sm font-bold text-slate-200">Kho Trang bị</h2>
          <button
            type="button"
            onClick={() => {
              setSelectedId('NEW');
              loadIntoForm(NEW_ITEM);
            }}
            className="rounded-lg bg-amber-500 px-2.5 py-1 text-xs font-bold text-slate-950 hover:bg-amber-400"
          >
            + Tạo mới
          </button>
        </div>
        <select value={tierFilter} onChange={(e) => setTierFilter(e.target.value)} className="input-cms">
          <option value="ALL">Tất cả bậc ({items.length})</option>
          {ITEM_TIERS.map((t) => (
            <option key={t} value={t}>
              {t}
            </option>
          ))}
        </select>

        <div className="flex max-h-[70vh] flex-col gap-1.5 overflow-y-auto pr-1">
          {filtered.map((it) => (
            <button
              key={it.id}
              type="button"
              onClick={() => {
                setSelectedId(it.id);
                loadIntoForm(it);
              }}
              className={`flex items-center justify-between rounded-lg border px-3 py-2 text-left transition ${
                selectedId === it.id
                  ? 'border-amber-400/70 bg-amber-500/10'
                  : 'border-slate-800 bg-slate-950/60 hover:border-slate-700'
              }`}
            >
              <div className="flex min-w-0 items-center gap-2.5">
                <img
                  src={getItemIconUrl(it.slug)}
                  alt={it.name}
                  className="h-7 w-7 shrink-0 rounded border border-slate-700 bg-slate-950 object-contain"
                />
                <div className="min-w-0">
                  <div className="truncate text-xs font-semibold text-slate-100">{it.name}</div>
                  <div className="text-[10px] text-slate-400">
                    {ITEM_TIER_VI[it.tier]} · <span className="text-amber-300">{it.totalCost}g</span>
                  </div>
                </div>
              </div>
              {it.recipeIds.length > 0 && (
                <span className="rounded bg-slate-800 px-1.5 py-0.5 text-[10px] text-slate-300">
                  {it.recipeIds.length} mảnh
                </span>
              )}
            </button>
          ))}
        </div>
      </aside>

      {/* Main Item Form */}
      <form onSubmit={handleSave} className="space-y-5 rounded-xl border border-slate-800 bg-slate-900/70 p-5">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 pb-4">
          <div className="flex items-center gap-3">
            <div
              className="flex h-11 w-11 items-center justify-center rounded-xl border-2 text-xs font-bold uppercase"
              style={{ backgroundColor: `${form.iconColor}25`, borderColor: form.iconColor, color: form.iconColor }}
            >
              {form.iconKey.slice(0, 3)}
            </div>
            <div>
              <h2 className="text-lg font-bold text-slate-100">
                {selectedId === 'NEW' ? 'Tạo Trang bị Mới' : form.name}
              </h2>
              <p className="text-xs text-slate-400">
                {form.tier} · Tổng giá <strong className="text-amber-300">{form.totalCost}g</strong> (Phí ghép:{' '}
                <strong className="text-emerald-300">{combineCost}g</strong>)
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <label className="flex cursor-pointer items-center gap-2 rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs">
              <input
                type="checkbox"
                checked={form.isPublished}
                onChange={(e) => setForm({ ...form, isPublished: e.target.checked })}
                className="accent-emerald-500"
              />
              <span>Published</span>
            </label>
            {selectedId !== 'NEW' && (
              <button
                type="button"
                disabled={saving}
                onClick={handleDelete}
                className="rounded-lg border border-rose-500/40 bg-rose-950/50 px-3 py-1.5 text-xs font-semibold text-rose-300 hover:bg-rose-900/60"
              >
                Xóa
              </button>
            )}
            <button
              type="submit"
              disabled={saving || Boolean(effectsErr) || !validation.success}
              className="rounded-lg bg-amber-500 px-4 py-1.5 text-xs font-bold text-slate-950 hover:bg-amber-400 disabled:opacity-40"
            >
              {saving ? 'Đang lưu...' : selectedId === 'NEW' ? 'Tạo Trang bị' : 'Lưu Trang bị'}
            </button>
          </div>
        </div>

        {(effectsErr || !validation.success) && (
          <div className="rounded-lg border border-rose-500/40 bg-rose-950/50 p-3 text-xs text-rose-200">
            {effectsErr ??
              (!validation.success
                ? validation.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join(' · ')
                : '')}
          </div>
        )}

        {/* Identity */}
        <div className="grid grid-cols-1 gap-3 md:grid-cols-6">
          <Field label="Tên trang bị">
            <input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} className="input-cms" />
          </Field>
          <Field label="Slug">
            <input
              value={form.slug}
              onChange={(e) => setForm({ ...form, slug: e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, '') })}
              className="input-cms font-mono"
            />
          </Field>
          <Field label="Bậc (Tier)">
            <select
              value={form.tier}
              onChange={(e) => setForm({ ...form, tier: e.target.value as ItemConfig['tier'] })}
              className="input-cms"
            >
              {ITEM_TIERS.map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Tổng giá vàng">
            <input
              type="number"
              step="50"
              min="0"
              value={form.totalCost}
              onChange={(e) => setForm({ ...form, totalCost: Math.max(0, Math.round(Number(e.target.value) || 0)) })}
              className="input-cms font-mono"
            />
          </Field>
          <Field label="Icon Key">
            <input value={form.iconKey} onChange={(e) => setForm({ ...form, iconKey: e.target.value })} className="input-cms font-mono" />
          </Field>
          <Field label="Màu biểu tượng">
            <div className="flex items-center gap-1.5">
              <input
                type="color"
                value={form.iconColor}
                onChange={(e) => setForm({ ...form, iconColor: e.target.value })}
                className="h-8 w-8 cursor-pointer rounded border border-slate-700 bg-slate-950"
              />
              <input value={form.iconColor} onChange={(e) => setForm({ ...form, iconColor: e.target.value })} className="input-cms font-mono" />
            </div>
          </Field>
        </div>

        <Field label="Mô tả">
          <input value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} className="input-cms" />
        </Field>

        {/* Crafting Recipe Tree Selector */}
        <section className="rounded-xl border border-slate-800 bg-slate-950/60 p-4">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-xs font-bold tracking-wider text-amber-400 uppercase">
                Cây Công thức Ghép đồ (Recipe Tree)
              </h3>
              <p className="text-[11px] text-slate-400">
                Tổng mảnh thành phần: {componentSum}g · Phí ghép còn lại: {combineCost}g
              </p>
            </div>
            <select
              value=""
              onChange={(e) => addComponent(e.target.value)}
              className="w-64 rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs text-slate-100"
            >
              <option value="">+ Thêm trang bị thành phần...</option>
              {items
                .filter((it) => it.id !== selectedId)
                .map((it) => (
                  <option key={it.id} value={it.id}>
                    [{it.tier}] {it.name} ({it.totalCost}g)
                  </option>
                ))}
            </select>
          </div>

          {form.recipeIds.length === 0 ? (
            <p className="text-xs text-slate-500">Trang bị cơ bản (không cần mảnh ghép).</p>
          ) : (
            <div className="flex flex-wrap gap-2">
              {form.recipeIds.map((cid, idx) => {
                const comp = itemById.get(cid);
                return (
                  <div
                    key={`${cid}-${idx}`}
                    className="flex items-center gap-2 rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs"
                  >
                    <span
                      className="h-3 w-3 rounded-sm"
                      style={{ backgroundColor: comp?.iconColor ?? '#64748b' }}
                    />
                    <span className="font-semibold text-slate-100">{comp?.name ?? cid}</span>
                    <span className="text-[11px] text-amber-300">{comp?.totalCost ?? 0}g</span>
                    <button
                      type="button"
                      onClick={() => removeComponentAt(idx)}
                      className="ml-1 text-rose-400 hover:text-rose-300"
                    >
                      ✕
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* Stats Grid */}
        <section>
          <h3 className="mb-2 text-xs font-bold tracking-wider text-sky-400 uppercase">Chỉ số cộng thêm</h3>
          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4 lg:grid-cols-5">
            {STAT_FIELDS.map(([key, label]) => (
              <Field key={key} label={label}>
                <input
                  type="number"
                  step="any"
                  value={form.stats[key] ?? ''}
                  placeholder="0"
                  onChange={(e) => setStat(key, e.target.value)}
                  className="input-cms font-mono"
                />
              </Field>
            ))}
          </div>
        </section>

        {/* Unique Passive & Effect Pipeline */}
        <section className="space-y-3 rounded-xl border border-slate-800 bg-slate-950/60 p-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Field label="Tên Nội tại duy nhất (Unique Passive)">
              <input
                value={form.uniquePassiveName ?? ''}
                placeholder="VD: Carve, Windfury..."
                onChange={(e) => setForm({ ...form, uniquePassiveName: e.target.value || null })}
                className="input-cms"
              />
            </Field>
            <Field label="Hồi chiêu Kích hoạt (Active Cooldown, s)">
              <input
                type="number"
                min="0"
                step="1"
                value={form.activeCooldown}
                onChange={(e) => setForm({ ...form, activeCooldown: Math.max(0, Number(e.target.value) || 0) })}
                className="input-cms font-mono"
              />
            </Field>
          </div>
          <div className="grid grid-cols-1 gap-3 xl:grid-cols-2">
            <Field label="Passive Effects JSON (EffectNode[])">
              <textarea
                rows={5}
                spellCheck={false}
                value={passiveJson}
                onChange={(e) => editEffectsJson('passive', e.target.value)}
                className="w-full rounded-lg border border-slate-800 bg-slate-900 p-2 font-mono text-[11px] text-slate-200 focus:border-amber-400 focus:outline-none"
              />
            </Field>
            <Field label="Active Effects JSON (EffectNode[])">
              <textarea
                rows={5}
                spellCheck={false}
                value={activeJson}
                onChange={(e) => editEffectsJson('active', e.target.value)}
                className="w-full rounded-lg border border-slate-800 bg-slate-900 p-2 font-mono text-[11px] text-slate-200 focus:border-amber-400 focus:outline-none"
              />
            </Field>
          </div>
        </section>
      </form>
    </div>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="block space-y-1">
      <span className="block text-[11px] font-medium text-slate-400">{label}</span>
      {children}
    </label>
  );
}
