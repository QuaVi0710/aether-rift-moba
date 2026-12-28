import { useCallback, useEffect, useState } from 'react';
import {
  adminApi,
  getStoredToken,
  setStoredToken,
  type AdminOverview,
  type AdminUser,
} from './api.ts';
import { ChampionEditor } from './components/ChampionEditor.tsx';
import { SkillEditor } from './components/SkillEditor.tsx';
import { ItemEditor } from './components/ItemEditor.tsx';

type Tab = 'CHAMPIONS' | 'SKILLS' | 'ITEMS';

export function App() {
  const [user, setUser] = useState<AdminUser | null>(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [email, setEmail] = useState('admin@aetherrift.local');
  const [password, setPassword] = useState('ChangeMeAdmin123!');
  const [authError, setAuthError] = useState('');

  const [tab, setTab] = useState<Tab>('CHAMPIONS');
  const [overview, setOverview] = useState<AdminOverview | null>(null);
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const [publishNotes, setPublishNotes] = useState('');
  const [showHistory, setShowHistory] = useState(false);
  const [dirtyCount, setDirtyCount] = useState(0);

  const notify = useCallback((kind: 'ok' | 'err', text: string) => {
    setToast({ kind, text });
    window.setTimeout(() => setToast((cur) => (cur?.text === text ? null : cur)), 3800);
  }, []);

  const loadOverview = useCallback(async () => {
    try {
      const data = await adminApi.overview();
      setOverview(data);
    } catch (err) {
      notify('err', (err as Error).message);
    }
  }, [notify]);

  useEffect(() => {
    const token = getStoredToken();
    if (!token) {
      setAuthLoading(false);
      return;
    }
    adminApi
      .me()
      .then(({ user: u }) => {
        if (u.role !== 'ADMIN') {
          setStoredToken(null);
          setAuthError('Tài khoản này không có quyền ADMIN.');
        } else {
          setUser(u);
        }
      })
      .catch(() => setStoredToken(null))
      .finally(() => setAuthLoading(false));
  }, []);

  useEffect(() => {
    if (user) void loadOverview();
  }, [user, loadOverview]);

  async function handleLogin(e: React.FormEvent) {
    e.preventDefault();
    setAuthError('');
    setBusy(true);
    try {
      const { user: u, token } = await adminApi.login(email.trim(), password);
      if (u.role !== 'ADMIN') {
        setAuthError('Chỉ tài khoản có vai trò ADMIN mới được truy cập CMS.');
        return;
      }
      setStoredToken(token);
      setUser(u);
    } catch (err) {
      setAuthError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  function handleLogout() {
    setStoredToken(null);
    setUser(null);
    setOverview(null);
  }

  async function handlePublish() {
    setBusy(true);
    try {
      const res = await adminApi.publish(publishNotes.trim() || 'Live balance patch');
      setPublishNotes('');
      setDirtyCount(0);
      notify('ok', `Hot-Reload thành công! Server đã lên Config v${res.version} (${res.champions} tướng, ${res.items} trang bị).`);
      await loadOverview();
    } catch (err) {
      notify('err', (err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const handleDataChanged = useCallback(async () => {
    setDirtyCount((n) => n + 1);
    await loadOverview();
  }, [loadOverview]);

  if (authLoading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-950 text-slate-300">
        Đang kiểm tra phiên Admin...
      </div>
    );
  }

  if (!user) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-slate-950 p-6 text-slate-100">
        <form
          onSubmit={handleLogin}
          className="w-full max-w-md space-y-5 rounded-2xl border border-amber-500/25 bg-slate-900/90 p-7 shadow-2xl"
        >
          <div>
            <p className="text-xs font-semibold tracking-widest text-amber-400 uppercase">Aether Rift · Live Ops</p>
            <h1 className="mt-1 text-2xl font-bold">Admin Balance CMS</h1>
            <p className="mt-1 text-xs text-slate-400">
              Đăng nhập bằng tài khoản Super Admin để quản trị Tướng, Kỹ năng, Trang bị &amp; Hot-Reload.
            </p>
          </div>
          {authError && (
            <div className="rounded-lg border border-rose-500/40 bg-rose-950/60 px-3 py-2 text-xs text-rose-200">
              {authError}
            </div>
          )}
          <label className="block space-y-1 text-xs">
            <span className="text-slate-300">Email Admin</span>
            <input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 focus:border-amber-400 focus:outline-none"
            />
          </label>
          <label className="block space-y-1 text-xs">
            <span className="text-slate-300">Mật khẩu</span>
            <input
              type="password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 focus:border-amber-400 focus:outline-none"
            />
          </label>
          <button
            type="submit"
            disabled={busy}
            className="w-full rounded-lg bg-amber-500 px-4 py-2.5 text-sm font-bold text-slate-950 transition hover:bg-amber-400 disabled:opacity-50"
          >
            {busy ? 'Đang đăng nhập...' : 'Đăng nhập Admin CMS'}
          </button>
          <p className="text-center text-[11px] text-slate-500">
            Seed mặc định: <code className="text-slate-300">admin@aetherrift.local</code> /{' '}
            <code className="text-slate-300">ChangeMeAdmin123!</code>
          </p>
        </form>
      </main>
    );
  }

  return (
    <div className="flex min-h-screen flex-col bg-slate-950 text-slate-100">
      {/* Top Bar */}
      <header className="sticky top-0 z-20 border-b border-slate-800 bg-slate-900/95 backdrop-blur">
        <div className="mx-auto flex max-w-[1600px] flex-wrap items-center justify-between gap-3 px-5 py-3">
          <div className="flex items-center gap-4">
            <div>
              <h1 className="text-base font-bold text-amber-400">Aether Rift · Admin CMS</h1>
              <p className="text-[11px] text-slate-400">
                {user.displayName} ({user.email}) · Live Config{' '}
                <button
                  type="button"
                  onClick={() => setShowHistory((v) => !v)}
                  className="font-semibold text-sky-400 underline decoration-dotted hover:text-sky-300"
                >
                  v{overview?.configVersion ?? '...'}
                </button>
              </p>
            </div>

            <nav className="flex rounded-lg border border-slate-800 bg-slate-950 p-1 text-xs font-semibold">
              {([
                ['CHAMPIONS', `Tướng (${overview?.champions.length ?? 0})`],
                ['SKILLS', `Kỹ năng (${overview?.skills.length ?? 0})`],
                ['ITEMS', `Trang bị (${overview?.items.length ?? 0})`],
              ] as const).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setTab(key)}
                  className={`rounded-md px-3 py-1.5 transition ${
                    tab === key ? 'bg-amber-500 text-slate-950' : 'text-slate-400 hover:text-slate-100'
                  }`}
                >
                  {label}
                </button>
              ))}
            </nav>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <input
              type="text"
              placeholder="Ghi chú bản vá (tùy chọn)..."
              value={publishNotes}
              onChange={(e) => setPublishNotes(e.target.value)}
              className="w-52 rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs text-slate-100 focus:border-amber-400 focus:outline-none"
            />
            <button
              type="button"
              disabled={busy}
              onClick={handlePublish}
              className="flex items-center gap-2 rounded-lg bg-emerald-500 px-3.5 py-1.5 text-xs font-bold text-slate-950 transition hover:bg-emerald-400 disabled:opacity-50"
            >
              <span>Publish &amp; Hot-Reload</span>
              {dirtyCount > 0 && (
                <span className="rounded-full bg-slate-950/30 px-1.5 py-0.5 text-[10px]">
                  {dirtyCount} thay đổi
                </span>
              )}
            </button>
            <button
              type="button"
              onClick={handleLogout}
              className="rounded-lg border border-slate-700 px-3 py-1.5 text-xs text-slate-300 hover:bg-slate-800"
            >
              Đăng xuất
            </button>
          </div>
        </div>

        {showHistory && overview && (
          <div className="border-t border-slate-800 bg-slate-950/90 px-5 py-2.5 text-xs">
            <div className="mx-auto flex max-w-[1600px] flex-wrap items-center gap-3">
              <span className="font-semibold text-slate-400">Lịch sử Publish gần nhất:</span>
              {overview.publishes.map((p) => (
                <span
                  key={p.version}
                  className="rounded border border-slate-800 bg-slate-900 px-2 py-0.5 text-[11px] text-slate-300"
                >
                  <strong className="text-sky-400">v{p.version}</strong> · {p.notes || 'Patch'} ({p.publishedBy})
                </span>
              ))}
            </div>
          </div>
        )}
      </header>

      {toast && (
        <div
          className={`fixed right-5 bottom-5 z-50 rounded-xl border px-4 py-2.5 text-xs font-medium shadow-xl ${
            toast.kind === 'ok'
              ? 'border-emerald-500/40 bg-emerald-950/95 text-emerald-200'
              : 'border-rose-500/40 bg-rose-950/95 text-rose-200'
          }`}
        >
          {toast.text}
        </div>
      )}

      <main className="mx-auto w-full max-w-[1600px] flex-1 p-5">
        {!overview ? (
          <div className="py-20 text-center text-sm text-slate-400">Đang tải dữ liệu cân bằng từ Server...</div>
        ) : tab === 'CHAMPIONS' ? (
          <ChampionEditor
            champions={overview.champions}
            onChanged={handleDataChanged}
            onJumpToSkills={() => setTab('SKILLS')}
            notify={notify}
          />
        ) : tab === 'SKILLS' ? (
          <SkillEditor
            champions={overview.champions}
            skills={overview.skills}
            onChanged={handleDataChanged}
            notify={notify}
          />
        ) : (
          <ItemEditor items={overview.items} onChanged={handleDataChanged} notify={notify} />
        )}
      </main>
    </div>
  );
}
