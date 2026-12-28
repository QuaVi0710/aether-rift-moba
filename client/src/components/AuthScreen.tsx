import { useState } from 'react';
import { useAppStore } from '../store/useAppStore.ts';

export function AuthScreen() {
  const setAuth = useAppStore((s) => s.setAuth);

  const [mode, setMode] = useState<'LOGIN' | 'REGISTER'>('LOGIN');
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('player1@aetherrift.local');
  const [password, setPassword] = useState('Player123!');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const loginWith = async (targetEmail: string, targetPassword: string) => {
    setError(null);
    setLoading(true);
    try {
      const endpoint = mode === 'LOGIN' ? '/api/auth/login' : '/api/auth/register';
      const body =
        mode === 'LOGIN'
          ? { email: targetEmail, password: targetPassword }
          : { username, email: targetEmail, password: targetPassword, displayName: username };
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? 'Đăng nhập thất bại');
        return;
      }
      setAuth(data.user, data.token);
    } catch {
      setError('Không kết nối được Máy Chủ (hãy khởi chạy Server cổng 2567).');
    } finally {
      setLoading(false);
    }
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    await loginWith(email, password);
  };

  return (
    <div className="flex h-full w-full items-center justify-center bg-[radial-gradient(ellipse_at_top,_#0a1d37_0%,_#010a13_72%)] p-4 text-[#f0e6d2]">
      <div className="w-[440px] max-w-full rounded-xl border border-[#785a28] bg-[#0a1428]/95 p-7 shadow-[0_0_50px_rgba(0,0,0,0.9)]">
        <div className="text-center">
          <div className="text-[11px] font-bold tracking-[0.28em] text-[#c89b3c] uppercase">Đấu Trường 5v5</div>
          <h1 className="mt-1 text-3xl font-black tracking-[0.18em] text-[#f0e6d2]">AETHER RIFT</h1>
          <p className="mt-1 text-xs text-[#a09b8c]">Liên Minh Nguyên Bản · Đồng Bộ Máy Chủ 30Hz</p>
        </div>

        <div className="mt-5 grid grid-cols-2 gap-2 text-xs">
          <button
            type="button"
            onClick={() => setMode('LOGIN')}
            className={`rounded border py-2 font-bold tracking-wider uppercase transition ${
              mode === 'LOGIN'
                ? 'border-[#c89b3c] bg-[#1e2328] text-[#f0e6d2]'
                : 'border-[#1e2d44] bg-[#010a13] text-[#a09b8c] hover:text-[#f0e6d2]'
            }`}
          >
            Đăng Nhập
          </button>
          <button
            type="button"
            onClick={() => setMode('REGISTER')}
            className={`rounded border py-2 font-bold tracking-wider uppercase transition ${
              mode === 'REGISTER'
                ? 'border-[#c89b3c] bg-[#1e2328] text-[#f0e6d2]'
                : 'border-[#1e2d44] bg-[#010a13] text-[#a09b8c] hover:text-[#f0e6d2]'
            }`}
          >
            Đăng Ký
          </button>
        </div>

        <form onSubmit={submit} className="mt-4 space-y-3 text-xs">
          {mode === 'REGISTER' && (
            <input
              type="text"
              required
              placeholder="Tên tài khoản (vd: anh_hung_01)"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              className="w-full rounded border border-[#463714] bg-[#010a13] px-3 py-2.5 text-[#f0e6d2] outline-none focus:border-[#c89b3c]"
            />
          )}
          <input
            type="email"
            required
            placeholder="Địa chỉ Email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className="w-full rounded border border-[#463714] bg-[#010a13] px-3 py-2.5 text-[#f0e6d2] outline-none focus:border-[#c89b3c]"
          />
          <input
            type="password"
            required
            placeholder="Mật khẩu"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className="w-full rounded border border-[#463714] bg-[#010a13] px-3 py-2.5 text-[#f0e6d2] outline-none focus:border-[#c89b3c]"
          />

          {error && (
            <div className="rounded border border-rose-500/60 bg-rose-950/70 px-3 py-2 text-rose-200">{error}</div>
          )}

          <button
            type="submit"
            disabled={loading}
            className="w-full rounded border border-[#c89b3c] bg-gradient-to-b from-[#1e2d44] to-[#0a1428] py-2.5 text-sm font-black tracking-widest text-[#f0e6d2] uppercase shadow-lg transition hover:border-[#f0e6d2] hover:from-[#2c4160] disabled:opacity-50"
          >
            {loading ? 'Đang kết nối...' : mode === 'LOGIN' ? 'VÀO SẢNH CHÍNH' : 'TẠO TÀI KHOẢN'}
          </button>
        </form>

        <div className="mt-4 border-t border-[#1e2d44] pt-3 text-center text-[11px] text-[#a09b8c]">
          Tài khoản thử: <span className="text-[#c89b3c]">player1@aetherrift.local</span> /{' '}
          <span className="text-[#c89b3c]">Player123!</span>
        </div>
      </div>
    </div>
  );
}
