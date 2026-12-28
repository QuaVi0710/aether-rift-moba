import { useEffect, useState } from 'react';
import {
  CHAMPION_ROLES,
  RESOURCE_TYPES,
  ROLE_VI,
  championConfigSchema,
  getChampionIconUrl,
  type ChampionConfig,
} from '@moba/shared';
import { adminApi, type AdminChampion } from '../api.ts';

const MODEL_PRESETS = ['BRUISER', 'MAGE_ROBE', 'RANGER', 'BLADE_ASSASSIN', 'COLOSSUS', 'ENCHANTER'] as const;

const NEW_CHAMPION: ChampionConfig = {
  slug: 'new-champion',
  name: 'New Champion',
  title: 'The Unbound',
  role: 'FIGHTER',
  resourceType: 'MANA',
  isPublished: true,
  baseHp: 600,
  hpPerLevel: 95,
  baseResource: 340,
  resourcePerLevel: 45,
  baseAd: 64,
  adPerLevel: 3.5,
  baseArmor: 34,
  armorPerLevel: 4.0,
  baseMr: 32,
  mrPerLevel: 1.8,
  baseAttackSpeed: 0.7,
  attackSpeedPerLevel: 0.03,
  attackRange: 4.8,
  moveSpeed: 340,
  visual: {
    modelPreset: 'BRUISER',
    primaryColor: '#2563eb',
    secondaryColor: '#e2e8f0',
    emissiveColor: '#38bdf8',
    scale: 1.0,
    avatarKey: 'new-champion',
  },
};

interface Props {
  champions: AdminChampion[];
  onChanged: () => Promise<void>;
  onJumpToSkills: () => void;
  notify: (kind: 'ok' | 'err', text: string) => void;
}

export function ChampionEditor({ champions, onChanged, onJumpToSkills, notify }: Props) {
  const [selectedId, setSelectedId] = useState<string | 'NEW'>(champions[0]?.id ?? 'NEW');
  const [form, setForm] = useState<ChampionConfig>(champions[0] ?? NEW_CHAMPION);
  const [query, setQuery] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (selectedId === 'NEW') return;
    const found = champions.find((c) => c.id === selectedId);
    if (found) setForm(found);
    else if (champions[0]) {
      setSelectedId(champions[0].id);
      setForm(champions[0]);
    }
  }, [champions, selectedId]);

  const validation = championConfigSchema.safeParse(form);
  const filtered = champions.filter((c) =>
    `${c.name} ${c.slug} ${c.role}`.toLowerCase().includes(query.toLowerCase()),
  );
  const selectedChamp = selectedId === 'NEW' ? null : champions.find((c) => c.id === selectedId) ?? null;

  function pickChampion(c: AdminChampion) {
    setSelectedId(c.id);
    setForm(c);
  }

  function startNew() {
    setSelectedId('NEW');
    setForm({ ...NEW_CHAMPION, visual: { ...NEW_CHAMPION.visual } });
  }

  function setNum<K extends keyof ChampionConfig>(key: K, raw: string) {
    const val = Number(raw);
    setForm((prev) => ({ ...prev, [key]: Number.isFinite(val) ? val : 0 }));
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    if (!validation.success) {
      notify('err', 'Cấu hình tướng chưa hợp lệ — kiểm tra lại các trường báo đỏ.');
      return;
    }
    setSaving(true);
    try {
      if (selectedId === 'NEW') {
        const { champion } = await adminApi.createChampion(validation.data);
        setSelectedId(champion.id);
        notify('ok', `Đã tạo tướng ${champion.name}. Nhấn Publish để áp dụng vào trận mới.`);
      } else {
        const { champion } = await adminApi.updateChampion(selectedId, validation.data);
        notify('ok', `Đã lưu tướng ${champion.name}.`);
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
    if (!window.confirm(`Xóa tướng "${form.name}"? Các kỹ năng gắn với tướng sẽ trở về trạng thái chưa gán.`)) {
      return;
    }
    setSaving(true);
    try {
      await adminApi.deleteChampion(selectedId);
      setSelectedId('NEW');
      setForm(NEW_CHAMPION);
      notify('ok', `Đã xóa tướng ${form.name}.`);
      await onChanged();
    } catch (err) {
      notify('err', (err as Error).message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="grid grid-cols-1 gap-5 lg:grid-cols-[300px_1fr]">
      {/* Sidebar List */}
      <aside className="flex flex-col gap-3 rounded-xl border border-slate-800 bg-slate-900/70 p-4">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-sm font-bold text-slate-200">Danh sách Tướng</h2>
          <button
            type="button"
            onClick={startNew}
            className="rounded-lg bg-amber-500 px-2.5 py-1 text-xs font-bold text-slate-950 hover:bg-amber-400"
          >
            + Tạo mới
          </button>
        </div>
        <input
          type="text"
          placeholder="Tìm theo tên, slug, vai trò..."
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs text-slate-100 focus:border-amber-400 focus:outline-none"
        />
        <div className="flex max-h-[70vh] flex-col gap-1.5 overflow-y-auto pr-1">
          {filtered.map((c) => (
            <button
              key={c.id}
              type="button"
              onClick={() => pickChampion(c)}
              className={`flex items-center justify-between rounded-lg border px-3 py-2 text-left transition ${
                selectedId === c.id
                  ? 'border-amber-400/70 bg-amber-500/10'
                  : 'border-slate-800 bg-slate-950/60 hover:border-slate-700'
              }`}
            >
              <div className="flex items-center gap-2.5">
                <img
                  src={getChampionIconUrl(c.slug)}
                  alt={c.name}
                  className="h-8 w-8 shrink-0 rounded-full border-2 object-cover object-top"
                  style={{ borderColor: c.visual.emissiveColor }}
                />
                <div>
                  <div className="text-xs font-bold text-slate-100">{c.name}</div>
                  <div className="text-[10px] text-slate-400">
                    {ROLE_VI[c.role]} · {c.skills.length} chiêu
                  </div>
                </div>
              </div>
              <span
                className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                  c.isPublished ? 'bg-emerald-500/15 text-emerald-300' : 'bg-slate-700 text-slate-400'
                }`}
              >
                {c.isPublished ? 'LIVE' : 'DRAFT'}
              </span>
            </button>
          ))}
        </div>
      </aside>

      {/* Main Editor Form */}
      <form onSubmit={handleSave} className="space-y-5 rounded-xl border border-slate-800 bg-slate-900/70 p-5">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 pb-4">
          <div className="flex items-center gap-3">
            <div
              className="flex h-12 w-12 items-center justify-center rounded-xl border-2 text-lg font-black shadow-lg"
              style={{
                background: `linear-gradient(135deg, ${form.visual.primaryColor}, ${form.visual.secondaryColor})`,
                borderColor: form.visual.emissiveColor,
                boxShadow: `0 0 18px ${form.visual.emissiveColor}44`,
              }}
            >
              {form.name.slice(0, 1).toUpperCase()}
            </div>
            <div>
              <h2 className="text-lg font-bold text-slate-100">
                {selectedId === 'NEW' ? 'Tạo Tướng Mới' : `${form.name} — ${form.title}`}
              </h2>
              <p className="text-xs text-slate-400">
                Slug: <code className="text-amber-300">{form.slug}</code> · Model GLB:{' '}
                <code className="text-sky-300">/models/{form.slug}.glb</code>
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
              <span>Phát hành (Published)</span>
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
              disabled={saving || !validation.success}
              className="rounded-lg bg-amber-500 px-4 py-1.5 text-xs font-bold text-slate-950 hover:bg-amber-400 disabled:opacity-40"
            >
              {saving ? 'Đang lưu...' : selectedId === 'NEW' ? 'Tạo Tướng' : 'Lưu thay đổi'}
            </button>
          </div>
        </div>

        {!validation.success && (
          <div className="rounded-lg border border-rose-500/40 bg-rose-950/50 p-3 text-xs text-rose-200">
            <strong>Lỗi Schema:</strong>{' '}
            {validation.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join(' · ')}
          </div>
        )}

        {/* Identity */}
        <section className="grid grid-cols-1 gap-3 md:grid-cols-5">
          <Field label="Tên tướng">
            <input
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
              className="input-cms"
            />
          </Field>
          <Field label="Slug (a-z0-9-)">
            <input
              value={form.slug}
              onChange={(e) => setForm({ ...form, slug: e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, '') })}
              className="input-cms font-mono"
            />
          </Field>
          <Field label="Danh hiệu (Title)">
            <input
              value={form.title}
              onChange={(e) => setForm({ ...form, title: e.target.value })}
              className="input-cms"
            />
          </Field>
          <Field label="Vai trò (Role)">
            <select
              value={form.role}
              onChange={(e) => setForm({ ...form, role: e.target.value as ChampionConfig['role'] })}
              className="input-cms"
            >
              {CHAMPION_ROLES.map((r) => (
                <option key={r} value={r}>
                  {r}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Tài nguyên">
            <select
              value={form.resourceType}
              onChange={(e) => setForm({ ...form, resourceType: e.target.value as ChampionConfig['resourceType'] })}
              className="input-cms"
            >
              {RESOURCE_TYPES.map((r) => (
                <option key={r} value={r}>
                  {r}
                </option>
              ))}
            </select>
          </Field>
        </section>

        {/* Combat Stats Base & Per-Level */}
        <section>
          <h3 className="mb-2 text-xs font-bold tracking-wider text-amber-400 uppercase">
            Chỉ số Chiến đấu (Cơ bản &amp; Tăng theo cấp)
          </h3>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-7">
            {(
              [
                ['baseHp', 'HP cơ bản'],
                ['hpPerLevel', 'HP / cấp'],
                ['baseResource', 'Mana/NL cơ bản'],
                ['resourcePerLevel', 'Mana / cấp'],
                ['baseAd', 'AD cơ bản'],
                ['adPerLevel', 'AD / cấp'],
                ['baseArmor', 'Giáp cơ bản'],
                ['armorPerLevel', 'Giáp / cấp'],
                ['baseMr', 'Kháng phép'],
                ['mrPerLevel', 'MR / cấp'],
                ['baseAttackSpeed', 'Tốc đánh'],
                ['attackSpeedPerLevel', 'AS / cấp'],
                ['attackRange', 'Tầm đánh'],
                ['moveSpeed', 'Tốc chạy'],
              ] as const
            ).map(([key, label]) => (
              <Field key={key} label={label}>
                <input
                  type="number"
                  step="any"
                  value={form[key]}
                  onChange={(e) => setNum(key, e.target.value)}
                  className="input-cms font-mono"
                />
              </Field>
            ))}
          </div>
          <p className="mt-2 text-[11px] text-slate-400">
            Ước tính cấp 18: <strong>{Math.round(form.baseHp + form.hpPerLevel * 17)} HP</strong> ·{' '}
            <strong>{(form.baseAd + form.adPerLevel * 17).toFixed(1)} AD</strong> ·{' '}
            <strong>{(form.baseArmor + form.armorPerLevel * 17).toFixed(1)} Giáp</strong> ·{' '}
            <strong>{(form.baseMr + form.mrPerLevel * 17).toFixed(1)} MR</strong>
          </p>
        </section>

        {/* 3D Visual Config */}
        <section>
          <h3 className="mb-2 text-xs font-bold tracking-wider text-sky-400 uppercase">
            Ngoại hình 3D &amp; Bảng màu
          </h3>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
            <Field label="Model Preset">
              <select
                value={form.visual.modelPreset}
                onChange={(e) =>
                  setForm({
                    ...form,
                    visual: { ...form.visual, modelPreset: e.target.value as ChampionConfig['visual']['modelPreset'] },
                  })
                }
                className="input-cms"
              >
                {MODEL_PRESETS.map((p) => (
                  <option key={p} value={p}>
                    {p}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Scale (0.6-1.8)">
              <input
                type="number"
                step="0.05"
                min="0.6"
                max="1.8"
                value={form.visual.scale}
                onChange={(e) => setForm({ ...form, visual: { ...form.visual, scale: Number(e.target.value) || 1 } })}
                className="input-cms font-mono"
              />
            </Field>
            <Field label="Avatar Key">
              <input
                value={form.visual.avatarKey}
                onChange={(e) => setForm({ ...form, visual: { ...form.visual, avatarKey: e.target.value } })}
                className="input-cms font-mono"
              />
            </Field>
            {(
              [
                ['primaryColor', 'Màu chính'],
                ['secondaryColor', 'Màu phụ'],
                ['emissiveColor', 'Màu phát sáng'],
              ] as const
            ).map(([k, label]) => (
              <Field key={k} label={label}>
                <div className="flex items-center gap-2">
                  <input
                    type="color"
                    value={form.visual[k]}
                    onChange={(e) => setForm({ ...form, visual: { ...form.visual, [k]: e.target.value } })}
                    className="h-8 w-10 cursor-pointer rounded border border-slate-700 bg-slate-950"
                  />
                  <input
                    value={form.visual[k]}
                    onChange={(e) => setForm({ ...form, visual: { ...form.visual, [k]: e.target.value } })}
                    className="input-cms font-mono"
                  />
                </div>
              </Field>
            ))}
          </div>
        </section>

        {/* Assigned Skills summary */}
        {selectedChamp && (
          <section className="rounded-lg border border-slate-800 bg-slate-950/60 p-3.5">
            <div className="mb-2 flex items-center justify-between">
              <h3 className="text-xs font-bold text-slate-200">Bộ chiêu thức hiện tại ({selectedChamp.skills.length})</h3>
              <button
                type="button"
                onClick={onJumpToSkills}
                className="text-xs font-semibold text-amber-400 hover:text-amber-300"
              >
                Mở Trình quản lý Kỹ năng →
              </button>
            </div>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-5">
              {(['PASSIVE', 'Q', 'W', 'E', 'R'] as const).map((slot) => {
                const sk = selectedChamp.skills.find((s) => s.slot === slot);
                return (
                  <div key={slot} className="rounded-lg border border-slate-800 bg-slate-900/90 p-2.5">
                    <div className="flex items-center justify-between">
                      <span className="rounded bg-amber-500/20 px-1.5 py-0.5 text-[10px] font-bold text-amber-300">
                        {slot}
                      </span>
                      {sk && (
                        <span
                          className="h-2.5 w-2.5 rounded-full"
                          style={{ backgroundColor: sk.vfx.primaryColor }}
                        />
                      )}
                    </div>
                    <div className="mt-1.5 truncate text-xs font-semibold text-slate-100">
                      {sk ? sk.name : 'Chưa gán'}
                    </div>
                    <div className="truncate text-[10px] text-slate-400">{sk ? sk.archetype : '—'}</div>
                  </div>
                );
              })}
            </div>
          </section>
        )}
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
