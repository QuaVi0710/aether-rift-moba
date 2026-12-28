import { useEffect, useState } from 'react';
import {
  CC_TYPES,
  DAMAGE_TYPES,
  FALLBACK_ICONS,
  SKILL_ARCHETYPES,
  SKILL_SLOTS,
  getSkillIconUrl,
  skillConfigSchema,
  type EffectNode,
  type SkillConfig,
} from '@moba/shared';
import { adminApi, type AdminChampion, type AdminSkill } from '../api.ts';

const VFX_SHAPES = ['ORB', 'BOLT', 'RING', 'CONE', 'BEAM', 'ZONE', 'SLASH', 'AURA'] as const;
const PARTICLE_PRESETS = ['SPARK', 'ARCANE', 'FLAME', 'FROST', 'VOID', 'NATURE', 'STEEL'] as const;

const NEW_SKILL: SkillConfig = {
  championId: null,
  slot: 'Q',
  name: 'New Ability',
  description: 'Deals damage to enemies hit.',
  archetype: 'SKILLSHOT_LINEAR',
  cooldowns: [8, 7, 6, 5, 4],
  costs: [50, 55, 60, 65, 70],
  range: 12,
  radius: 1.2,
  width: 1.4,
  projectileSpeed: 28,
  castTime: 0.2,
  maxRank: 5,
  effects: [
    {
      type: 'DAMAGE',
      damageType: 'MAGIC',
      baseByRank: [80, 120, 160, 200, 240],
      scaling: { adRatio: 0, apRatio: 0.7, targetMaxHpRatio: 0, targetMissingHpRatio: 0, casterMaxHpRatio: 0 },
    },
  ],
  vfx: {
    primaryColor: '#38bdf8',
    secondaryColor: '#ffffff',
    shape: 'BOLT',
    radius: 1.2,
    particlePreset: 'ARCANE',
    sfxKey: 'cast_default',
  },
};

function parseNumList(text: string): number[] {
  return text
    .split(',')
    .map((s) => Number(s.trim()))
    .filter((n) => Number.isFinite(n));
}

interface Props {
  champions: AdminChampion[];
  skills: AdminSkill[];
  onChanged: () => Promise<void>;
  notify: (kind: 'ok' | 'err', text: string) => void;
}

export function SkillEditor({ champions, skills, onChanged, notify }: Props) {
  const [filterChamp, setFilterChamp] = useState<string>('ALL');
  const [selectedId, setSelectedId] = useState<string | 'NEW'>(skills[0]?.id ?? 'NEW');
  const [form, setForm] = useState<SkillConfig>(skills[0] ?? NEW_SKILL);
  const [cooldownText, setCooldownText] = useState((skills[0] ?? NEW_SKILL).cooldowns.join(', '));
  const [costText, setCostText] = useState((skills[0] ?? NEW_SKILL).costs.join(', '));
  const [jsonText, setJsonText] = useState(() => JSON.stringify(skills[0] ?? NEW_SKILL, null, 2));
  const [jsonErr, setJsonErr] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const champNameById = new Map(champions.map((c) => [c.id, c.name]));
  const champSlugById = new Map(champions.map((c) => [c.id, c.slug]));

  function syncForm(next: SkillConfig) {
    setForm(next);
    setCooldownText(next.cooldowns.join(', '));
    setCostText(next.costs.join(', '));
    setJsonText(JSON.stringify(next, null, 2));
    setJsonErr(null);
  }

  useEffect(() => {
    if (selectedId === 'NEW') return;
    const found = skills.find((s) => s.id === selectedId);
    if (found) syncForm(found);
  }, [skills, selectedId]);

  const filtered = skills.filter((s) => {
    if (filterChamp === 'ALL') return true;
    if (filterChamp === 'UNASSIGNED') return !s.championId;
    return s.championId === filterChamp;
  });

  const validation = skillConfigSchema.safeParse(form);

  function updateForm(updater: (prev: SkillConfig) => SkillConfig) {
    setForm((prev) => {
      const next = updater(prev);
      setJsonText(JSON.stringify(next, null, 2));
      setJsonErr(null);
      return next;
    });
  }

  function handleJsonEdit(raw: string) {
    setJsonText(raw);
    try {
      const parsed = JSON.parse(raw);
      const checked = skillConfigSchema.safeParse(parsed);
      if (!checked.success) {
        setJsonErr(checked.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join(' | '));
        return;
      }
      setJsonErr(null);
      setForm(checked.data);
      setCooldownText(checked.data.cooldowns.join(', '));
      setCostText(checked.data.costs.join(', '));
    } catch (e) {
      setJsonErr(`JSON Syntax Error: ${(e as Error).message}`);
    }
  }

  function addEffect(type: EffectNode['type']) {
    let node: EffectNode;
    if (type === 'DAMAGE') {
      node = {
        type: 'DAMAGE',
        damageType: 'MAGIC',
        baseByRank: [80, 120, 160, 200, 240],
        scaling: { adRatio: 0, apRatio: 0.6, targetMaxHpRatio: 0, targetMissingHpRatio: 0, casterMaxHpRatio: 0 },
      };
    } else if (type === 'CROWD_CONTROL') {
      node = { type: 'CROWD_CONTROL', ccType: 'SLOW', durationByRank: [1.5, 1.75, 2, 2.25, 2.5], magnitude: 0.35 };
    } else if (type === 'SHIELD') {
      node = {
        type: 'SHIELD',
        baseByRank: [90, 130, 170, 210, 250],
        scaling: { adRatio: 0, apRatio: 0.5, targetMaxHpRatio: 0, targetMissingHpRatio: 0, casterMaxHpRatio: 0 },
        durationSec: 3,
        targetSelf: true,
      };
    } else if (type === 'HEAL') {
      node = {
        type: 'HEAL',
        baseByRank: [75, 110, 145, 180, 215],
        scaling: { adRatio: 0, apRatio: 0.45, targetMaxHpRatio: 0, targetMissingHpRatio: 0, casterMaxHpRatio: 0 },
        targetSelf: true,
      };
    } else {
      node = { type: 'STAT_MODIFIER', stats: { moveSpeed: 30, attackSpeed: 0.2 }, durationSec: 4, targetSelf: true };
    }
    updateForm((prev) => ({ ...prev, effects: [...prev.effects, node] }));
  }

  function updateEffect(idx: number, nextNode: EffectNode) {
    updateForm((prev) => ({
      ...prev,
      effects: prev.effects.map((ef, i) => (i === idx ? nextNode : ef)),
    }));
  }

  function removeEffect(idx: number) {
    updateForm((prev) => ({
      ...prev,
      effects: prev.effects.filter((_, i) => i !== idx),
    }));
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    if (jsonErr || !validation.success) {
      notify('err', 'JSON/Schema kỹ năng chưa hợp lệ — hãy sửa các lỗi báo đỏ trước khi lưu.');
      return;
    }
    setSaving(true);
    try {
      if (selectedId === 'NEW') {
        const { skill } = await adminApi.createSkill(validation.data);
        setSelectedId(skill.id);
        notify('ok', `Đã tạo kỹ năng "${skill.name}".`);
      } else {
        const { skill } = await adminApi.updateSkill(selectedId, validation.data);
        notify('ok', `Đã cập nhật kỹ năng "${skill.name}".`);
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
    if (!window.confirm(`Xóa kỹ năng "${form.name}"?`)) return;
    setSaving(true);
    try {
      await adminApi.deleteSkill(selectedId);
      setSelectedId('NEW');
      syncForm(NEW_SKILL);
      notify('ok', `Đã xóa kỹ năng "${form.name}".`);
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
          <h2 className="text-sm font-bold text-slate-200">Thư viện Kỹ năng</h2>
          <button
            type="button"
            onClick={() => {
              setSelectedId('NEW');
              syncForm({
                ...NEW_SKILL,
                championId: filterChamp !== 'ALL' && filterChamp !== 'UNASSIGNED' ? filterChamp : null,
              });
            }}
            className="rounded-lg bg-amber-500 px-2.5 py-1 text-xs font-bold text-slate-950 hover:bg-amber-400"
          >
            + Tạo mới
          </button>
        </div>

        <select
          value={filterChamp}
          onChange={(e) => setFilterChamp(e.target.value)}
          className="input-cms"
        >
          <option value="ALL">Tất cả tướng ({skills.length})</option>
          <option value="UNASSIGNED">Chưa gán tướng</option>
          {champions.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name} ({c.skills.length})
            </option>
          ))}
        </select>

        <div className="flex max-h-[70vh] flex-col gap-1.5 overflow-y-auto pr-1">
          {filtered.map((s) => (
            <button
              key={s.id}
              type="button"
              onClick={() => {
                setSelectedId(s.id);
                syncForm(s);
              }}
              className={`flex items-center justify-between rounded-lg border px-3 py-2 text-left transition ${
                selectedId === s.id
                  ? 'border-amber-400/70 bg-amber-500/10'
                  : 'border-slate-800 bg-slate-950/60 hover:border-slate-700'
              }`}
            >
              <div className="flex min-w-0 items-center gap-2">
                <img
                  src={getSkillIconUrl(s.championId ? champSlugById.get(s.championId) ?? 'kaelen' : 'kaelen', s.slot)}
                  alt={s.name}
                  onError={(e) => { (e.currentTarget as HTMLImageElement).src = FALLBACK_ICONS.skill; }}
                  className="h-8 w-8 shrink-0 rounded border border-slate-700 object-cover"
                />
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <span className="rounded bg-slate-800 px-1.5 py-0.5 text-[10px] font-bold text-amber-300">
                      {s.slot}
                    </span>
                    <span className="truncate text-xs font-semibold text-slate-100">{s.name}</span>
                  </div>
                  <div className="mt-0.5 truncate text-[10px] text-slate-400">
                    {(s.championId ? champNameById.get(s.championId) : 'Unassigned') ?? 'Unassigned'} · {s.archetype}
                  </div>
                </div>
              </div>
              <span
                className="h-3 w-3 shrink-0 rounded-full"
                style={{ backgroundColor: s.vfx.primaryColor }}
              />
            </button>
          ))}
        </div>
      </aside>

      {/* Main Skill Form + Visual Preview + JSON Validator */}
      <form onSubmit={handleSave} className="space-y-5 rounded-xl border border-slate-800 bg-slate-900/70 p-5">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 pb-4">
          <div>
            <h2 className="text-lg font-bold text-slate-100">
              {selectedId === 'NEW' ? 'Tạo Kỹ năng Data-Driven' : `${form.slot} · ${form.name}`}
            </h2>
            <p className="text-xs text-slate-400">
              Archetype: <code className="text-sky-300">{form.archetype}</code> · {form.effects.length} Effect Nodes
            </p>
          </div>
          <div className="flex items-center gap-2">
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
              disabled={saving || Boolean(jsonErr) || !validation.success}
              className="rounded-lg bg-amber-500 px-4 py-1.5 text-xs font-bold text-slate-950 hover:bg-amber-400 disabled:opacity-40"
            >
              {saving ? 'Đang lưu...' : selectedId === 'NEW' ? 'Tạo Kỹ năng' : 'Lưu Kỹ năng'}
            </button>
          </div>
        </div>

        {/* Core fields */}
        <div className="grid grid-cols-1 gap-3 md:grid-cols-4">
          <Field label="Gán cho Tướng">
            <select
              value={form.championId ?? ''}
              onChange={(e) => updateForm((p) => ({ ...p, championId: e.target.value || null }))}
              className="input-cms"
            >
              <option value="">— Chưa gán (Pool chung) —</option>
              {champions.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name} ({c.role})
                </option>
              ))}
            </select>
          </Field>
          <Field label="Ô kỹ năng (Slot)">
            <select
              value={form.slot}
              onChange={(e) => updateForm((p) => ({ ...p, slot: e.target.value as SkillConfig['slot'] }))}
              className="input-cms"
            >
              {SKILL_SLOTS.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Tên kỹ năng">
            <input
              value={form.name}
              onChange={(e) => updateForm((p) => ({ ...p, name: e.target.value }))}
              className="input-cms"
            />
          </Field>
          <Field label="Archetype">
            <select
              value={form.archetype}
              onChange={(e) => updateForm((p) => ({ ...p, archetype: e.target.value as SkillConfig['archetype'] }))}
              className="input-cms"
            >
              {SKILL_ARCHETYPES.map((a) => (
                <option key={a} value={a}>
                  {a}
                </option>
              ))}
            </select>
          </Field>
        </div>

        <Field label="Mô tả">
          <input
            value={form.description}
            onChange={(e) => updateForm((p) => ({ ...p, description: e.target.value }))}
            className="input-cms"
          />
        </Field>

        {/* Numeric parameters */}
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-8">
          <Field label="Cooldowns (s)">
            <input
              value={cooldownText}
              onChange={(e) => {
                setCooldownText(e.target.value);
                const nums = parseNumList(e.target.value);
                if (nums.length > 0) updateForm((p) => ({ ...p, cooldowns: nums }));
              }}
              className="input-cms font-mono"
            />
          </Field>
          <Field label="Costs (Mana)">
            <input
              value={costText}
              onChange={(e) => {
                setCostText(e.target.value);
                const nums = parseNumList(e.target.value);
                if (nums.length > 0) updateForm((p) => ({ ...p, costs: nums }));
              }}
              className="input-cms font-mono"
            />
          </Field>
          <Field label="Range">
            <input
              type="number"
              step="0.5"
              value={form.range}
              onChange={(e) => updateForm((p) => ({ ...p, range: Number(e.target.value) || 0 }))}
              className="input-cms font-mono"
            />
          </Field>
          <Field label="Radius">
            <input
              type="number"
              step="0.2"
              value={form.radius}
              onChange={(e) => updateForm((p) => ({ ...p, radius: Number(e.target.value) || 0 }))}
              className="input-cms font-mono"
            />
          </Field>
          <Field label="Width">
            <input
              type="number"
              step="0.2"
              value={form.width}
              onChange={(e) => updateForm((p) => ({ ...p, width: Number(e.target.value) || 0 }))}
              className="input-cms font-mono"
            />
          </Field>
          <Field label="Proj Speed">
            <input
              type="number"
              step="1"
              value={form.projectileSpeed}
              onChange={(e) => updateForm((p) => ({ ...p, projectileSpeed: Number(e.target.value) || 0 }))}
              className="input-cms font-mono"
            />
          </Field>
          <Field label="Cast Time">
            <input
              type="number"
              step="0.05"
              value={form.castTime}
              onChange={(e) => updateForm((p) => ({ ...p, castTime: Number(e.target.value) || 0 }))}
              className="input-cms font-mono"
            />
          </Field>
          <Field label="Max Rank">
            <input
              type="number"
              min="1"
              max="5"
              value={form.maxRank}
              onChange={(e) => updateForm((p) => ({ ...p, maxRank: Math.max(1, Math.min(5, Number(e.target.value) || 1)) }))}
              className="input-cms font-mono"
            />
          </Field>
        </div>

        {/* VFX Config */}
        <div className="grid grid-cols-2 gap-3 rounded-lg border border-slate-800 bg-slate-950/60 p-3 sm:grid-cols-6">
          <Field label="VFX Primary">
            <div className="flex items-center gap-1.5">
              <input
                type="color"
                value={form.vfx.primaryColor}
                onChange={(e) => updateForm((p) => ({ ...p, vfx: { ...p.vfx, primaryColor: e.target.value } }))}
                className="h-8 w-8 cursor-pointer rounded border border-slate-700 bg-slate-950"
              />
              <input
                value={form.vfx.primaryColor}
                onChange={(e) => updateForm((p) => ({ ...p, vfx: { ...p.vfx, primaryColor: e.target.value } }))}
                className="input-cms font-mono"
              />
            </div>
          </Field>
          <Field label="VFX Secondary">
            <div className="flex items-center gap-1.5">
              <input
                type="color"
                value={form.vfx.secondaryColor}
                onChange={(e) => updateForm((p) => ({ ...p, vfx: { ...p.vfx, secondaryColor: e.target.value } }))}
                className="h-8 w-8 cursor-pointer rounded border border-slate-700 bg-slate-950"
              />
              <input
                value={form.vfx.secondaryColor}
                onChange={(e) => updateForm((p) => ({ ...p, vfx: { ...p.vfx, secondaryColor: e.target.value } }))}
                className="input-cms font-mono"
              />
            </div>
          </Field>
          <Field label="Shape">
            <select
              value={form.vfx.shape}
              onChange={(e) => updateForm((p) => ({ ...p, vfx: { ...p.vfx, shape: e.target.value as SkillConfig['vfx']['shape'] } }))}
              className="input-cms"
            >
              {VFX_SHAPES.map((sh) => (
                <option key={sh} value={sh}>
                  {sh}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Particle">
            <select
              value={form.vfx.particlePreset}
              onChange={(e) =>
                updateForm((p) => ({
                  ...p,
                  vfx: { ...p.vfx, particlePreset: e.target.value as SkillConfig['vfx']['particlePreset'] },
                }))
              }
              className="input-cms"
            >
              {PARTICLE_PRESETS.map((pt) => (
                <option key={pt} value={pt}>
                  {pt}
                </option>
              ))}
            </select>
          </Field>
          <Field label="VFX Radius">
            <input
              type="number"
              step="0.2"
              min="0.2"
              value={form.vfx.radius}
              onChange={(e) => updateForm((p) => ({ ...p, vfx: { ...p.vfx, radius: Math.max(0.2, Number(e.target.value) || 1) } }))}
              className="input-cms font-mono"
            />
          </Field>
          <Field label="SFX Key">
            <input
              value={form.vfx.sfxKey}
              onChange={(e) => updateForm((p) => ({ ...p, vfx: { ...p.vfx, sfxKey: e.target.value } }))}
              className="input-cms font-mono"
            />
          </Field>
        </div>

        {/* Modular Effects Pipeline Builder */}
        <section className="space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-xs font-bold tracking-wider text-amber-400 uppercase">
              Effect Pipeline ({form.effects.length})
            </h3>
            <div className="flex flex-wrap gap-1.5">
              {(['DAMAGE', 'CROWD_CONTROL', 'SHIELD', 'HEAL', 'STAT_MODIFIER'] as const).map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => addEffect(t)}
                  className="rounded border border-slate-700 bg-slate-950 px-2 py-1 text-[11px] font-semibold text-slate-200 hover:border-amber-400"
                >
                  + {t}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-2">
            {form.effects.map((ef, idx) => (
              <div key={idx} className="rounded-lg border border-slate-800 bg-slate-950/70 p-3">
                <div className="mb-2 flex items-center justify-between">
                  <span className="rounded bg-sky-500/20 px-2 py-0.5 text-[10px] font-bold text-sky-300">
                    #{idx + 1} {ef.type}
                  </span>
                  {form.effects.length > 1 && (
                    <button
                      type="button"
                      onClick={() => removeEffect(idx)}
                      className="text-[11px] text-rose-400 hover:text-rose-300"
                    >
                      Xóa effect
                    </button>
                  )}
                </div>

                {ef.type === 'DAMAGE' && (
                  <div className="grid grid-cols-2 gap-2 sm:grid-cols-6">
                    <Field label="Loại sát thương">
                      <select
                        value={ef.damageType}
                        onChange={(e) => updateEffect(idx, { ...ef, damageType: e.target.value as typeof ef.damageType })}
                        className="input-cms"
                      >
                        {DAMAGE_TYPES.map((dt) => (
                          <option key={dt} value={dt}>
                            {dt}
                          </option>
                        ))}
                      </select>
                    </Field>
                    <Field label="Base theo cấp">
                      <input
                        value={ef.baseByRank.join(', ')}
                        onChange={(e) => {
                          const nums = parseNumList(e.target.value);
                          if (nums.length > 0) updateEffect(idx, { ...ef, baseByRank: nums });
                        }}
                        className="input-cms font-mono"
                      />
                    </Field>
                    <Field label="AD Ratio">
                      <input
                        type="number"
                        step="0.05"
                        value={ef.scaling.adRatio}
                        onChange={(e) => updateEffect(idx, { ...ef, scaling: { ...ef.scaling, adRatio: Number(e.target.value) || 0 } })}
                        className="input-cms font-mono"
                      />
                    </Field>
                    <Field label="AP Ratio">
                      <input
                        type="number"
                        step="0.05"
                        value={ef.scaling.apRatio}
                        onChange={(e) => updateEffect(idx, { ...ef, scaling: { ...ef.scaling, apRatio: Number(e.target.value) || 0 } })}
                        className="input-cms font-mono"
                      />
                    </Field>
                    <Field label="%MaxHP Địch">
                      <input
                        type="number"
                        step="0.01"
                        value={ef.scaling.targetMaxHpRatio}
                        onChange={(e) =>
                          updateEffect(idx, { ...ef, scaling: { ...ef.scaling, targetMaxHpRatio: Number(e.target.value) || 0 } })
                        }
                        className="input-cms font-mono"
                      />
                    </Field>
                    <Field label="%Máu mất Địch">
                      <input
                        type="number"
                        step="0.01"
                        value={ef.scaling.targetMissingHpRatio}
                        onChange={(e) =>
                          updateEffect(idx, { ...ef, scaling: { ...ef.scaling, targetMissingHpRatio: Number(e.target.value) || 0 } })
                        }
                        className="input-cms font-mono"
                      />
                    </Field>
                  </div>
                )}

                {ef.type === 'CROWD_CONTROL' && (
                  <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                    <Field label="Loại CC">
                      <select
                        value={ef.ccType}
                        onChange={(e) => updateEffect(idx, { ...ef, ccType: e.target.value as typeof ef.ccType })}
                        className="input-cms"
                      >
                        {CC_TYPES.map((cc) => (
                          <option key={cc} value={cc}>
                            {cc}
                          </option>
                        ))}
                      </select>
                    </Field>
                    <Field label="Duration theo cấp (s)">
                      <input
                        value={ef.durationByRank.join(', ')}
                        onChange={(e) => {
                          const nums = parseNumList(e.target.value);
                          if (nums.length > 0) updateEffect(idx, { ...ef, durationByRank: nums });
                        }}
                        className="input-cms font-mono"
                      />
                    </Field>
                    <Field label="Slow Magnitude (0-1)">
                      <input
                        type="number"
                        step="0.05"
                        value={ef.magnitude ?? 0}
                        onChange={(e) => updateEffect(idx, { ...ef, magnitude: Number(e.target.value) || undefined })}
                        className="input-cms font-mono"
                      />
                    </Field>
                    <Field label="Knockback Dist">
                      <input
                        type="number"
                        step="0.5"
                        value={ef.knockbackDistance ?? 0}
                        onChange={(e) => updateEffect(idx, { ...ef, knockbackDistance: Number(e.target.value) || undefined })}
                        className="input-cms font-mono"
                      />
                    </Field>
                  </div>
                )}

                {(ef.type === 'SHIELD' || ef.type === 'HEAL') && (
                  <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                    <Field label="Base theo cấp">
                      <input
                        value={ef.baseByRank.join(', ')}
                        onChange={(e) => {
                          const nums = parseNumList(e.target.value);
                          if (nums.length > 0) updateEffect(idx, { ...ef, baseByRank: nums });
                        }}
                        className="input-cms font-mono"
                      />
                    </Field>
                    <Field label="AP Ratio">
                      <input
                        type="number"
                        step="0.05"
                        value={ef.scaling.apRatio}
                        onChange={(e) => updateEffect(idx, { ...ef, scaling: { ...ef.scaling, apRatio: Number(e.target.value) || 0 } })}
                        className="input-cms font-mono"
                      />
                    </Field>
                    <Field label="Caster MaxHP Ratio">
                      <input
                        type="number"
                        step="0.01"
                        value={ef.scaling.casterMaxHpRatio}
                        onChange={(e) =>
                          updateEffect(idx, { ...ef, scaling: { ...ef.scaling, casterMaxHpRatio: Number(e.target.value) || 0 } })
                        }
                        className="input-cms font-mono"
                      />
                    </Field>
                    {ef.type === 'SHIELD' && (
                      <Field label="Thời lượng (s)">
                        <input
                          type="number"
                          step="0.5"
                          value={ef.durationSec}
                          onChange={(e) => updateEffect(idx, { ...ef, durationSec: Math.max(0.5, Number(e.target.value) || 3) })}
                          className="input-cms font-mono"
                        />
                      </Field>
                    )}
                  </div>
                )}

                {ef.type === 'STAT_MODIFIER' && (
                  <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
                    <Field label="Thời lượng (s)">
                      <input
                        type="number"
                        step="0.5"
                        value={ef.durationSec}
                        onChange={(e) => updateEffect(idx, { ...ef, durationSec: Math.max(0, Number(e.target.value) || 0) })}
                        className="input-cms font-mono"
                      />
                    </Field>
                    {(['ad', 'ap', 'moveSpeed', 'attackSpeed'] as const).map((st) => (
                      <Field key={st} label={`+${st}`}>
                        <input
                          type="number"
                          step="any"
                          value={ef.stats[st] ?? 0}
                          onChange={(e) => {
                            const v = Number(e.target.value) || 0;
                            const nextStats = { ...ef.stats };
                            if (v === 0) delete nextStats[st];
                            else nextStats[st] = v;
                            updateEffect(idx, { ...ef, stats: nextStats });
                          }}
                          className="input-cms font-mono"
                        />
                      </Field>
                    ))}
                  </div>
                )}
              </div>
            ))}
          </div>
        </section>

        {/* Visual Preview + Live JSON Validator side-by-side */}
        <section className="grid grid-cols-1 gap-4 xl:grid-cols-2">
          <div className="rounded-xl border border-slate-800 bg-slate-950 p-4">
            <div className="mb-2 flex items-center justify-between">
              <h3 className="text-xs font-bold text-sky-400">Visual Hitbox &amp; VFX Preview</h3>
              <span className="text-[11px] text-slate-400">
                Range {form.range}m · Radius {form.radius || form.vfx.radius}m · Width {form.width}m
              </span>
            </div>
            <SkillVisualPreview skill={form} />
          </div>

          <div className="flex flex-col rounded-xl border border-slate-800 bg-slate-950 p-4">
            <div className="mb-2 flex items-center justify-between">
              <h3 className="text-xs font-bold text-amber-400">Live JSON Editor &amp; Schema Validator</h3>
              {!jsonErr && validation.success ? (
                <span className="rounded-full bg-emerald-500/20 px-2 py-0.5 text-[10px] font-bold text-emerald-300">
                  ✓ Valid @moba/shared Schema
                </span>
              ) : (
                <span className="rounded-full bg-rose-500/20 px-2 py-0.5 text-[10px] font-bold text-rose-300">
                  ✕ Invalid Schema
                </span>
              )}
            </div>
            <textarea
              value={jsonText}
              onChange={(e) => handleJsonEdit(e.target.value)}
              spellCheck={false}
              rows={13}
              className="w-full flex-1 rounded-lg border border-slate-800 bg-slate-900/90 p-2.5 font-mono text-[11px] leading-relaxed text-slate-200 focus:border-amber-400 focus:outline-none"
            />
            {(jsonErr || !validation.success) && (
              <p className="mt-2 text-[11px] text-rose-300">
                {jsonErr ??
                  (!validation.success
                    ? validation.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join(' · ')
                    : '')}
              </p>
            )}
          </div>
        </section>
      </form>
    </div>
  );
}

function SkillVisualPreview({ skill }: { skill: SkillConfig }) {
  const scale = 9.5; // px per game meter
  const cx = 85;
  const cy = 125;
  const rangePx = Math.min(240, Math.max(24, skill.range * scale));
  const radPx = Math.min(82, Math.max(12, (skill.radius || skill.vfx.radius || 1.5) * scale));
  const widthPx = Math.min(60, Math.max(12, (skill.width || 1.4) * scale));
  const c1 = skill.vfx.primaryColor;
  const c2 = skill.vfx.secondaryColor;

  return (
    <svg viewBox="0 0 380 250" className="h-60 w-full rounded-lg border border-slate-800 bg-[#07111c]">
      <defs>
        <pattern id="grid" width="20" height="20" patternUnits="userSpaceOnUse">
          <path d="M 20 0 L 0 0 0 20" fill="none" stroke="#1e293b" strokeWidth="0.7" />
        </pattern>
        <radialGradient id="vfxGlow">
          <stop offset="0%" stopColor={c2} stopOpacity="0.85" />
          <stop offset="55%" stopColor={c1} stopOpacity="0.45" />
          <stop offset="100%" stopColor={c1} stopOpacity="0" />
        </radialGradient>
      </defs>
      <rect width="380" height="250" fill="url(#grid)" />

      {/* Outer cast range ring */}
      {skill.range > 0 && (
        <circle cx={cx} cy={cy} r={rangePx} fill="none" stroke="#334155" strokeDasharray="4 4" strokeWidth="1.2" />
      )}

      {/* Archetype hitbox preview */}
      {(skill.archetype === 'SKILLSHOT_LINEAR' || skill.archetype === 'CHANNEL_BEAM') && (
        <g>
          <rect
            x={cx}
            y={cy - widthPx / 2}
            width={rangePx}
            height={widthPx}
            rx={widthPx / 2}
            fill={c1}
            fillOpacity={skill.archetype === 'CHANNEL_BEAM' ? 0.35 : 0.2}
            stroke={c1}
            strokeWidth="2"
          />
          <circle cx={cx + rangePx * 0.65} cy={cy} r={widthPx * 0.48} fill="url(#vfxGlow)" />
          <circle cx={cx + rangePx * 0.65} cy={cy} r={widthPx * 0.24} fill={c2} />
        </g>
      )}

      {(skill.archetype === 'SKILLSHOT_AOE' || skill.archetype === 'SUMMON_ZONE') && (
        <g>
          <line x1={cx} y1={cy} x2={cx + rangePx * 0.72} y2={cy} stroke={c1} strokeDasharray="3 3" strokeOpacity="0.6" />
          <circle cx={cx + rangePx * 0.72} cy={cy} r={radPx} fill="url(#vfxGlow)" stroke={c1} strokeWidth="2.2" />
          {skill.archetype === 'SUMMON_ZONE' && (
            <circle
              cx={cx + rangePx * 0.72}
              cy={cy}
              r={radPx * 0.65}
              fill="none"
              stroke={c2}
              strokeDasharray="6 4"
              strokeWidth="1.4"
            />
          )}
        </g>
      )}

      {skill.archetype === 'CONE_SWEEP' && (
        <path
          d={`M ${cx} ${cy} L ${cx + rangePx * 0.85} ${cy - rangePx * 0.5} A ${rangePx} ${rangePx} 0 0 1 ${cx + rangePx * 0.85} ${cy + rangePx * 0.5} Z`}
          fill={c1}
          fillOpacity="0.28"
          stroke={c1}
          strokeWidth="2"
        />
      )}

      {skill.archetype === 'DASH_BLINK' && (
        <g>
          <line x1={cx} y1={cy} x2={cx + rangePx * 0.8} y2={cy} stroke={c1} strokeWidth="4" strokeLinecap="round" />
          <polygon
            points={`${cx + rangePx * 0.8 + 14},${cy} ${cx + rangePx * 0.8 - 2},${cy - 10} ${cx + rangePx * 0.8 - 2},${cy + 10}`}
            fill={c2}
          />
          <circle cx={cx + rangePx * 0.8} cy={cy} r={radPx * 0.65} fill="url(#vfxGlow)" />
        </g>
      )}

      {skill.archetype === 'TARGETED_UNIT' && (
        <g>
          <line x1={cx} y1={cy} x2={cx + rangePx * 0.72} y2={cy} stroke={c1} strokeWidth="2.5" />
          <circle cx={cx + rangePx * 0.72} cy={cy} r="18" fill={c1} fillOpacity="0.25" stroke="#f43f5e" strokeWidth="2" />
          <text x={cx + rangePx * 0.72} y={cy + 4} textAnchor="middle" fill="#fecdd3" fontSize="10" fontWeight="700">
            TARGET
          </text>
        </g>
      )}

      {skill.archetype === 'SELF_BUFF' && (
        <g>
          <circle cx={cx} cy={cy} r={radPx} fill="url(#vfxGlow)" stroke={c1} strokeWidth="2.2" />
          <circle cx={cx} cy={cy} r={radPx * 0.55} fill="none" stroke={c2} strokeDasharray="4 3" strokeWidth="1.5" />
        </g>
      )}

      {/* Caster marker */}
      <circle cx={cx} cy={cy} r="11" fill="#0f172a" stroke="#38bdf8" strokeWidth="2.5" />
      <text x={cx} y={cy + 24} textAnchor="middle" fill="#94a3b8" fontSize="10" fontWeight="600">
        CASTER
      </text>
      <text x="368" y="238" textAnchor="end" fill="#64748b" fontSize="10">
        {skill.vfx.shape} · {skill.vfx.particlePreset} · {skill.vfx.sfxKey}
      </text>
    </svg>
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
