import { useEffect, useRef, useState } from 'react';
import { Client as ColyseusClient, type Room } from 'colyseus.js';
import {
  BOT_DIFFICULTIES,
  BOT_DIFF_VI,
  CHAMPION_ROLES,
  FALLBACK_ICONS,
  LANES,
  LANE_VI,
  ROLE_VI,
  SUMMONER_SPELLS,
  SUMMONER_VI,
  getChampionCircleIconUrl,
  getChampionIconUrl,
  getSpellIconUrl,
  type BotDifficulty,
  type ChampionRole,
  type GameConfigSnapshot,
  type LaneId,
  type SummonerSpellId,
} from '@moba/shared';
import { useAppStore } from '../store/useAppStore.ts';
import { getAdminUrl, getWsEndpoint } from '../net/endpoint.ts';

interface FriendItem {
  relationId: string;
  status: string;
  incoming: boolean;
  user: { id: string; username: string; displayName: string; status: string };
}

interface LobbySlotView {
  slotIndex: number;
  team: string;
  occupied: boolean;
  isBot: boolean;
  sessionId: string;
  displayName: string;
  championSlug: string;
  botDifficulty: string;
  assignedLane: string;
  spell1: string;
  spell2: string;
  locked: boolean;
}

type HubNav = 'PLAY' | 'HOME' | 'PROFILE' | 'COLLECTION';

function getColyseusClient() {
  return new ColyseusClient(getWsEndpoint());
}

function statusVi(status: string): string {
  if (status === 'IN_MATCH') return 'Đang trong trận';
  if (status === 'IN_LOBBY') return 'Trong sảnh chờ';
  if (status === 'ONLINE') return 'Trực tuyến';
  return 'Ngoại tuyến';
}

export function HubAndLobby() {
  const screen = useAppStore((s) => s.screen);
  const user = useAppStore((s) => s.user);
  const token = useAppStore((s) => s.token);
  const activeLobbyId = useAppStore((s) => s.activeLobbyId);
  const activeLobbyPassword = useAppStore((s) => s.activeLobbyPassword);
  const pendingInvite = useAppStore((s) => s.pendingInvite);
  const enterHub = useAppStore((s) => s.enterHub);
  const enterLobby = useAppStore((s) => s.enterLobby);
  const enterMatch = useAppStore((s) => s.enterMatch);
  const setPendingInvite = useAppStore((s) => s.setPendingInvite);
  const logout = useAppStore((s) => s.logout);

  const socialRef = useRef<Room | null>(null);
  const lobbyRef = useRef<Room | null>(null);
  const preJoinedLobbyRef = useRef<Room | null>(null);

  const safeSendSocial = (type: string, payload?: unknown) => {
    const r = socialRef.current;
    if (!r) return false;
    try {
      if ((r as any).connection?.isOpen === false) return false;
      r.send(type, payload);
      return true;
    } catch {
      return false;
    }
  };

  const [hubNav, setHubNav] = useState<HubNav>('PLAY');
  const [playSubMode, setPlaySubMode] = useState<'NORMAL' | 'CUSTOM'>('NORMAL');
  const [config, setConfig] = useState<GameConfigSnapshot | null>(null);
  const [friends, setFriends] = useState<FriendItem[]>([]);
  const [onlineMap, setOnlineMap] = useState<Record<string, string>>({});
  const [addFriendName, setAddFriendName] = useState('');
  const [friendMsg, setFriendMsg] = useState<string | null>(null);

  // Hub Chat & Matchmaking Queue
  const [hubChat, setHubChat] = useState<Array<{ from: string; text: string }>>([]);
  const [hubInput, setHubInput] = useState('');
  const [inQueue, setInQueue] = useState(false);
  const [quickFillBots, setQuickFillBots] = useState(true);
  const [matchOffer, setMatchOffer] = useState<{ offerId: string; totalPlayers: number; acceptedCount: number } | null>(null);

  // Custom Lobby Creator / Joiner
  const [customName, setCustomName] = useState('Phòng 5v5 Đấu Trường');
  const [customPassword, setCustomPassword] = useState('');
  const [joinRoomId, setJoinRoomId] = useState('');
  const [joinPassword, setJoinPassword] = useState('');
  const [lobbyErr, setLobbyErr] = useState<string | null>(null);

  // Active Lobby & Champ Select state
  const [lobbyPhase, setLobbyPhase] = useState<'WAITING' | 'CHAMP_SELECT' | 'LOADING' | 'STARTED'>('WAITING');
  const [lobbyTitle, setLobbyTitle] = useState('');
  const [lobbyCountdown, setLobbyCountdown] = useState(0);
  const [hostSessionId, setHostSessionId] = useState('');
  const [mySessionId, setMySessionId] = useState('');
  const [slots, setSlots] = useState<LobbySlotView[]>([]);
  const [lobbyChat, setLobbyChat] = useState<Array<{ from: string; text: string }>>([]);
  const [lobbyChatInput, setLobbyChatInput] = useState('');

  // Champion Select filters (ONLY active in CHAMP_SELECT!)
  const [champSearch, setChampSearch] = useState('');
  const [champRoleFilter, setChampRoleFilter] = useState<'ALL' | ChampionRole>('ALL');

  // Bot slot configuration in Custom Lobby
  const [botSlotTarget, setBotSlotTarget] = useState<number | null>(null);
  const [botDiff, setBotDiff] = useState<BotDifficulty>('MEDIUM');
  const [botLane, setBotLane] = useState<LaneId>('MID');

  const refreshFriends = async () => {
    if (!token) return;
    const res = await fetch('/api/friends', { headers: { Authorization: `Bearer ${token}` } });
    if (res.ok) {
      const data = await res.json();
      setFriends(data.friends ?? []);
    }
  };

  useEffect(() => {
    if (!user) return;
    fetch('/api/config')
      .then((r) => r.json())
      .then((cfg) => setConfig(cfg))
      .catch(() => {});
    void refreshFriends();

    let cancelled = false;
    const client = getColyseusClient();
    client
      .joinOrCreate('social', { userId: user.id, username: user.username, displayName: user.displayName })
      .then((room) => {
        if (cancelled) {
          void room.leave();
          return;
        }
        socialRef.current = room;

        room.onStateChange((st: any) => {
          const nextOnline: Record<string, string> = {};
          st.onlineUsers?.forEach((u: any) => {
            nextOnline[u.userId] = u.status;
          });
          setOnlineMap(nextOnline);
        });
        room.onMessage('hub_chat', (msg: { from: string; text: string }) => {
          setHubChat((prev) => [...prev.slice(-30), msg]);
        });
        room.onMessage('lobby_invite', (inv: { fromName: string; lobbyId: string; lobbyName: string; password: string }) => {
          setPendingInvite(inv);
        });
        room.onMessage('match_found', (offer) => setMatchOffer(offer));
        room.onMessage('match_found_update', (offer) => setMatchOffer(offer));
        room.onMessage('match_cancelled', (d: { reason: string }) => {
          setMatchOffer(null);
          setInQueue(false);
          setFriendMsg(d.reason);
        });
        room.onMessage('match_ready', (d: { lobbyId: string }) => {
          setMatchOffer(null);
          setInQueue(false);
          enterLobby(d.lobbyId, '');
        });
      })
      .catch(() => {});

    return () => {
      cancelled = true;
      void socialRef.current?.leave();
      socialRef.current = null;
    };
  }, [user?.id]);

  useEffect(() => {
    if (screen !== 'LOBBY' || !activeLobbyId || !user) return;
    let cancelled = false;
    setLobbyErr(null);

    const syncLobbyState = (st: any) => {
      if (!st) return;
      setLobbyTitle(st.name);
      setLobbyPhase(st.phase);
      setLobbyCountdown(st.countdownSec);
      setHostSessionId(st.hostSessionId);
      const list: LobbySlotView[] = [];
      st.slots?.forEach((s: any) => {
        list.push({
          slotIndex: s.slotIndex,
          team: s.team,
          occupied: s.occupied,
          isBot: s.isBot,
          sessionId: s.sessionId,
          displayName: s.displayName,
          championSlug: s.championSlug,
          botDifficulty: s.botDifficulty,
          assignedLane: s.assignedLane,
          spell1: s.spell1,
          spell2: s.spell2,
          locked: s.locked,
        });
      });
      setSlots(list);
    };

    const attachLobbyRoom = (room: Room) => {
      if (cancelled) {
        void room.leave();
        return;
      }
      lobbyRef.current = room;
      setMySessionId(room.sessionId);
      safeSendSocial('set_status', { status: 'IN_LOBBY' });

      if (room.state) syncLobbyState(room.state);
      room.onStateChange(syncLobbyState);

      room.onMessage('lobby_chat', (msg: { from: string; text: string }) => {
        setLobbyChat((prev) => [...prev.slice(-30), msg]);
      });

      room.onMessage('enter_match', (data: { matchRoomId: string }) => {
        const mySlot = lobbyRef.current?.state?.slots?.find((s: any) => s.sessionId === room.sessionId);
        safeSendSocial('set_status', { status: 'IN_MATCH' });
        enterMatch({
          matchRoomId: data.matchRoomId,
          userId: user.id,
          name: user.displayName,
          championSlug: mySlot?.championSlug ?? 'kaelen',
          team: mySlot?.team ?? 'BLUE',
          spell1: mySlot?.spell1 ?? 'FLASH',
          spell2: mySlot?.spell2 ?? 'HEAL',
        });
      });
    };

    const preJoined = preJoinedLobbyRef.current;
    if (preJoined && preJoined.roomId === activeLobbyId) {
      preJoinedLobbyRef.current = null;
      attachLobbyRoom(preJoined);
    } else {
      const client = getColyseusClient();
      client
        .joinById(activeLobbyId, {
          userId: user.id,
          displayName: user.displayName,
          password: activeLobbyPassword,
        })
        .then(attachLobbyRoom)
        .catch((err) => {
          const raw = String(err?.message ?? '');
          const viMsg = raw.toLowerCase().includes('not found')
            ? 'Không tìm thấy phòng hoặc phòng đã đóng.'
            : raw || 'Không thể tham gia phòng.';
          setLobbyErr(viMsg);
          enterHub();
        });
    }

    return () => {
      cancelled = true;
      void lobbyRef.current?.leave();
      lobbyRef.current = null;
      safeSendSocial('set_status', { status: 'ONLINE' });
    };
  }, [screen, activeLobbyId]);

  const createCustomLobby = async () => {
    setLobbyErr(null);
    try {
      const client = getColyseusClient();
      const created = await client.create('lobby', {
        name: customName,
        password: customPassword,
        mode: 'CUSTOM',
        userId: user?.id,
        displayName: user?.displayName,
      });
      preJoinedLobbyRef.current = created;
      enterLobby(created.roomId, customPassword);
    } catch (e: any) {
      setLobbyErr(e?.message ? `Không thể tạo phòng: ${e.message}` : 'Không thể tạo phòng.');
    }
  };

  const sendFriendRequest = async () => {
    if (!token || !addFriendName.trim()) return;
    const res = await fetch('/api/friends/request', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ username: addFriendName.trim() }),
    });
    const d = await res.json();
    setFriendMsg(res.ok ? 'Đã gửi lời mời kết bạn!' : d.error ?? 'Không gửi được lời mời.');
    setAddFriendName('');
    void refreshFriends();
  };

  const respondFriend = async (relationId: string, action: 'ACCEPT' | 'DECLINE') => {
    if (!token) return;
    await fetch(`/api/friends/${relationId}/respond`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ action }),
    });
    void refreshFriends();
  };

  const mySlot = slots.find((s) => s.sessionId === mySessionId);
  const isHost = hostSessionId === mySessionId && mySessionId !== '';
  const champions = config?.champions ?? [];
  const champBySlug = new Map(champions.map((c) => [c.slug, c]));

  const filteredChampSelect = champions.filter((c) => {
    const matchesRole = champRoleFilter === 'ALL' || c.role === champRoleFilter;
    const matchesText = `${c.name} ${c.title} ${ROLE_VI[c.role]}`.toLowerCase().includes(champSearch.toLowerCase());
    return matchesRole && matchesText;
  });

  const selectedChampInfo = mySlot ? champBySlug.get(mySlot.championSlug) : null;

  return (
    <div className="flex h-full w-full flex-col bg-[#010a13] text-[#f0e6d2]">
      {/* 1:1 Hextech LoL Client Top Navigation Bar */}
      <header className="flex items-center justify-between border-b-2 border-[#785a28] bg-gradient-to-b from-[#0a1428] to-[#010a13] px-5 py-2.5 shadow-xl">
        <div className="flex items-center gap-3">
          {/* Prominent LoL CHƠI Button */}
          <button
            type="button"
            onClick={() => {
              if (screen === 'LOBBY' && lobbyPhase === 'WAITING') enterHub();
              setHubNav('PLAY');
            }}
            className="flex items-center gap-2 rounded border-2 border-[#c89b3c] bg-gradient-to-b from-[#0f2f46] to-[#091c2b] px-5 py-1.5 text-sm font-black tracking-[0.16em] text-[#f0e6d2] uppercase shadow-[0_0_18px_rgba(10,200,185,0.35)] transition hover:border-[#f0e6d2] hover:from-[#154566]"
          >
            <span className="text-[#0ac8b9]">▶</span>
            <span>CHƠI</span>
          </button>

          {screen === 'HUB' ? (
            <nav className="ml-2 flex items-center gap-1 text-xs font-bold tracking-wider uppercase">
              {([
                ['HOME', 'Trang Chủ'],
                ['PROFILE', 'Hồ Sơ'],
                ['COLLECTION', 'Bộ Sưu Tập'],
              ] as const).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setHubNav(key)}
                  className={`border-b-2 px-3.5 py-2 transition ${
                    hubNav === key
                      ? 'border-[#c89b3c] text-[#f0e6d2]'
                      : 'border-transparent text-[#a09b8c] hover:text-[#f0e6d2]'
                  }`}
                >
                  {label}
                </button>
              ))}
              {user?.role === 'ADMIN' && (
                <a
                  href={getAdminUrl()}
                  target="_blank"
                  rel="noreferrer"
                  className="ml-1 rounded border border-[#785a28] bg-[#1e2328] px-3 py-1.5 text-[11px] font-bold text-[#c89b3c] hover:border-[#c89b3c]"
                >
                  Quản Trị CMS
                </a>
              )}
            </nav>
          ) : (
            <div className="ml-2 flex items-center gap-3">
              <span className="text-xs font-bold tracking-widest text-[#c89b3c] uppercase">
                {lobbyPhase === 'WAITING'
                  ? `Phòng Chờ · ${lobbyTitle}`
                  : lobbyPhase === 'CHAMP_SELECT'
                    ? 'Chọn Tướng 5v5'
                    : 'Đang Tải Trận Đấu'}
              </span>
              {lobbyPhase === 'WAITING' && (
                <button
                  type="button"
                  onClick={enterHub}
                  className="rounded border border-[#785a28] bg-[#0a1428] px-3 py-1 text-[11px] font-semibold text-[#f0e6d2] hover:border-[#c89b3c]"
                >
                  ← Rời Phòng
                </button>
              )}
            </div>
          )}
        </div>

        <div className="flex items-center gap-3 text-xs">
          <div className="flex items-center gap-2 rounded border border-[#463714] bg-[#0a1428] px-3 py-1">
            <span className="h-2 w-2 rounded-full bg-emerald-400" />
            <span className="font-bold text-[#f0e6d2]">{user?.displayName}</span>
            <span className="text-[#a09b8c]">@{user?.username}</span>
          </div>
          <button
            type="button"
            onClick={logout}
            className="rounded border border-[#463714] bg-[#0a1428] px-3 py-1 text-[#a09b8c] hover:border-[#c89b3c] hover:text-[#f0e6d2]"
          >
            Đăng xuất
          </button>
        </div>
      </header>

      {/* Main Content + Right Social Sidebar */}
      <div className="grid min-h-0 flex-1 grid-cols-12">
        <div className="col-span-9 overflow-y-auto bg-[radial-gradient(circle_at_top,_#0c1e35_0%,_#010a13_72%)] p-5">
          {/* ==================== HUB: PLAY / MODE SELECTOR ==================== */}
          {screen === 'HUB' && hubNav === 'PLAY' && (
            <div className="mx-auto max-w-4xl space-y-5">
              {/* Sub-mode tabs */}
              <div className="flex items-center gap-2 border-b border-[#463714] pb-3">
                <button
                  type="button"
                  onClick={() => {
                    setLobbyErr(null);
                    setPlaySubMode('NORMAL');
                  }}
                  className={`rounded border px-4 py-2 text-xs font-black tracking-wider uppercase transition ${
                    playSubMode === 'NORMAL'
                      ? 'border-[#c89b3c] bg-[#14233b] text-[#f0e6d2]'
                      : 'border-[#1e2d44] bg-[#0a1428] text-[#a09b8c] hover:text-[#f0e6d2]'
                  }`}
                >
                  Đấu Thường 5v5
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setLobbyErr(null);
                    setPlaySubMode('CUSTOM');
                  }}
                  className={`rounded border px-4 py-2 text-xs font-black tracking-wider uppercase transition ${
                    playSubMode === 'CUSTOM'
                      ? 'border-[#c89b3c] bg-[#14233b] text-[#f0e6d2]'
                      : 'border-[#1e2d44] bg-[#0a1428] text-[#a09b8c] hover:text-[#f0e6d2]'
                  }`}
                >
                  Đấu Tùy Chọn 5v5
                </button>
              </div>

              {playSubMode === 'NORMAL' ? (
                <div className="rounded-xl border border-[#785a28] bg-[#0a1428]/90 p-6 shadow-2xl">
                  <div className="text-[11px] font-bold tracking-[0.2em] text-[#0ac8b9] uppercase">
                    Bản Đồ 5v5 · Đấu Trường Cổ Đại
                  </div>
                  <h2 className="mt-1 text-2xl font-black text-[#f0e6d2]">Đấu Thường 5v5 — Ghép Trận Tự Động</h2>
                  <p className="mt-1.5 text-xs text-[#a09b8c]">
                    Tìm trận 5v5 → Chấp nhận trận đấu → Vào phòng Chọn Tướng &amp; Phép Bổ Trợ → Tải trận và chiến đấu.
                  </p>
                  <div className="mt-5 flex flex-wrap items-center gap-4">
                    <button
                      type="button"
                      onClick={() => {
                        if (inQueue) {
                          socialRef.current?.send('queue_leave');
                          setInQueue(false);
                        } else {
                          socialRef.current?.send('queue_join', { quickFillBots });
                          setInQueue(true);
                        }
                      }}
                      className={`rounded border-2 px-8 py-3 text-sm font-black tracking-widest uppercase shadow-lg transition ${
                        inQueue
                          ? 'border-rose-400 bg-rose-900/80 text-white hover:bg-rose-800'
                          : 'border-[#c89b3c] bg-gradient-to-b from-[#173a54] to-[#0a1e2e] text-[#f0e6d2] hover:border-[#f0e6d2]'
                      }`}
                    >
                      {inQueue ? '✕ HỦY TÌM TRẬN...' : 'TÌM TRẬN'}
                    </button>
                    <label className="flex cursor-pointer items-center gap-2 text-xs text-[#cdbe91]">
                      <input
                        type="checkbox"
                        checked={quickFillBots}
                        onChange={(e) => setQuickFillBots(e.target.checked)}
                        className="accent-[#c89b3c]"
                      />
                      Tự động bổ sung Bot AI vào vị trí trống để vào chọn tướng ngay
                    </label>
                  </div>
                </div>
              ) : (
                <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
                  <div className="rounded-xl border border-[#785a28] bg-[#0a1428]/90 p-5">
                    <h3 className="text-base font-black text-[#c89b3c]">Tạo Phòng Tùy Chọn 5v5</h3>
                    <p className="mt-1 text-[11px] text-[#a09b8c]">
                      Mời bạn bè, thêm/xóa Bot AI cho 2 đội Xanh/Đỏ rồi bắt đầu vào Chọn Tướng.
                    </p>
                    <div className="mt-4 space-y-2.5 text-xs">
                      <input
                        type="text"
                        value={customName}
                        onChange={(e) => setCustomName(e.target.value)}
                        placeholder="Tên phòng tùy chọn"
                        className="w-full rounded border border-[#463714] bg-[#010a13] px-3 py-2 text-[#f0e6d2] outline-none focus:border-[#c89b3c]"
                      />
                      <input
                        type="password"
                        value={customPassword}
                        onChange={(e) => setCustomPassword(e.target.value)}
                        placeholder="Mật khẩu phòng (để trống nếu công khai)"
                        className="w-full rounded border border-[#463714] bg-[#010a13] px-3 py-2 text-[#f0e6d2] outline-none focus:border-[#c89b3c]"
                      />
                      <button
                        type="button"
                        onClick={createCustomLobby}
                        className="w-full rounded border border-[#c89b3c] bg-[#142d46] py-2.5 font-black tracking-wider text-[#f0e6d2] uppercase hover:bg-[#1c3e5e]"
                      >
                        TẠO PHÒNG TÙY CHỌN
                      </button>
                    </div>
                  </div>

                  <div className="rounded-xl border border-[#463714] bg-[#0a1428]/90 p-5">
                    <h3 className="text-base font-black text-[#f0e6d2]">Tham Gia Bằng Mã Phòng</h3>
                    <p className="mt-1 text-[11px] text-[#a09b8c]">Nhập mã phòng do bạn bè chia sẻ để vào cùng sảnh chờ.</p>
                    <div className="mt-4 space-y-2.5 text-xs">
                      <input
                        type="text"
                        value={joinRoomId}
                        onChange={(e) => setJoinRoomId(e.target.value)}
                        placeholder="Nhập Mã Phòng"
                        className="w-full rounded border border-[#463714] bg-[#010a13] px-3 py-2 text-[#f0e6d2] outline-none focus:border-[#c89b3c]"
                      />
                      <input
                        type="password"
                        value={joinPassword}
                        onChange={(e) => setJoinPassword(e.target.value)}
                        placeholder="Mật khẩu (nếu có)"
                        className="w-full rounded border border-[#463714] bg-[#010a13] px-3 py-2 text-[#f0e6d2] outline-none focus:border-[#c89b3c]"
                      />
                      <button
                        type="button"
                        onClick={() => joinRoomId.trim() && enterLobby(joinRoomId.trim(), joinPassword)}
                        className="w-full rounded border border-[#785a28] bg-[#1e2328] py-2.5 font-bold tracking-wider text-[#c89b3c] uppercase hover:border-[#c89b3c]"
                      >
                        THAM GIA PHÒNG
                      </button>
                    </div>
                  </div>
                </div>
              )}

              {lobbyErr && (
                <div className="rounded border border-rose-500/60 bg-rose-950/70 p-3 text-xs text-rose-200">{lobbyErr}</div>
              )}

              {/* Hub Chat */}
              <div className="rounded-xl border border-[#463714] bg-[#0a1428]/80 p-4">
                <div className="text-[11px] font-bold tracking-widest text-[#c89b3c] uppercase">Trò Chuyện Sảnh Chung</div>
                <div className="mt-2 h-28 space-y-1 overflow-y-auto text-xs">
                  {hubChat.length === 0 && <div className="text-[#5b5a56]">Chưa có tin nhắn nào trong sảnh.</div>}
                  {hubChat.map((m, i) => (
                    <div key={i}>
                      <span className="font-bold text-[#c89b3c]">{m.from}: </span>
                      <span className="text-[#f0e6d2]">{m.text}</span>
                    </div>
                  ))}
                </div>
                <form
                  className="mt-2 flex gap-2"
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (!hubInput.trim()) return;
                    socialRef.current?.send('hub_chat', { text: hubInput.trim() });
                    setHubInput('');
                  }}
                >
                  <input
                    type="text"
                    value={hubInput}
                    onChange={(e) => setHubInput(e.target.value)}
                    placeholder="Nhập tin nhắn toàn sảnh..."
                    className="flex-1 rounded border border-[#463714] bg-[#010a13] px-3 py-1.5 text-xs text-[#f0e6d2] outline-none focus:border-[#c89b3c]"
                  />
                  <button
                    type="submit"
                    className="rounded border border-[#785a28] bg-[#1e2328] px-4 py-1.5 text-xs font-bold text-[#f0e6d2] hover:border-[#c89b3c]"
                  >
                    Gửi
                  </button>
                </form>
              </div>
            </div>
          )}

          {/* ==================== HUB: HOME / PROFILE / COLLECTION (VIEW ONLY, NO CHAMP PICK!) ==================== */}
          {screen === 'HUB' && hubNav === 'HOME' && (
            <div className="mx-auto max-w-4xl space-y-5">
              <div className="rounded-xl border border-[#785a28] bg-gradient-to-r from-[#0a1c34] to-[#0a1428] p-7">
                <div className="text-xs font-bold tracking-[0.22em] text-[#0ac8b9] uppercase">Mùa Giải 1 · Aether Rift</div>
                <h2 className="mt-2 text-3xl font-black text-[#f0e6d2]">Chào mừng, {user?.displayName}!</h2>
                <p className="mt-2 max-w-2xl text-xs leading-relaxed text-[#cdbe91]">
                  Chiến trường 5v5 chuẩn 3 tầng cao độ đã sẵn sàng cùng 6 Tướng nguyên bản, 26 Trang bị ghép phân cấp và hệ thống Bot AI chiến thuật. Nhấn nút <strong className="text-[#c89b3c]">CHƠI</strong> góc trên bên trái để bắt đầu tìm trận hoặc tạo phòng tùy chọn.
                </p>
                <button
                  type="button"
                  onClick={() => setHubNav('PLAY')}
                  className="mt-5 rounded border border-[#c89b3c] bg-[#142d46] px-6 py-2.5 text-xs font-black tracking-widest text-[#f0e6d2] uppercase hover:bg-[#1c3e5e]"
                >
                  ĐẾN PHÒNG TÌM TRẬN →
                </button>
              </div>
            </div>
          )}

          {screen === 'HUB' && hubNav === 'PROFILE' && (
            <div className="mx-auto max-w-3xl rounded-xl border border-[#785a28] bg-[#0a1428] p-6">
              <h2 className="text-xl font-black text-[#c89b3c]">Hồ Sơ Anh Hùng</h2>
              <div className="mt-4 grid grid-cols-2 gap-4 text-xs">
                <div className="rounded border border-[#463714] bg-[#010a13] p-4">
                  <div className="text-[#a09b8c]">Tên hiển thị</div>
                  <div className="mt-1 text-base font-bold text-[#f0e6d2]">{user?.displayName}</div>
                </div>
                <div className="rounded border border-[#463714] bg-[#010a13] p-4">
                  <div className="text-[#a09b8c]">Tài khoản</div>
                  <div className="mt-1 text-base font-bold text-[#0ac8b9]">@{user?.username}</div>
                </div>
                <div className="rounded border border-[#463714] bg-[#010a13] p-4">
                  <div className="text-[#a09b8c]">Vai trò hệ thống</div>
                  <div className="mt-1 font-bold text-[#c89b3c]">{user?.role === 'ADMIN' ? 'Quản Trị Viên' : 'Người Chơi'}</div>
                </div>
                <div className="rounded border border-[#463714] bg-[#010a13] p-4">
                  <div className="text-[#a09b8c]">Phiên bản cân bằng hiện tại</div>
                  <div className="mt-1 font-bold text-[#f0e6d2]">Bản vá v{config?.version ?? 1}</div>
                </div>
              </div>
            </div>
          )}

          {screen === 'HUB' && hubNav === 'COLLECTION' && (
            <div className="mx-auto max-w-5xl space-y-4">
              <div>
                <h2 className="text-xl font-black text-[#c89b3c]">Bộ Sưu Tập Tướng (Chỉ xem thông tin)</h2>
                <p className="text-xs text-[#a09b8c]">
                  Việc chọn tướng chỉ diễn ra trong màn hình Chọn Tướng sau khi đã bắt đầu trận đấu.
                </p>
              </div>
              <div className="grid grid-cols-2 gap-4 md:grid-cols-3">
                {champions.map((c) => (
                  <div key={c.slug} className="overflow-hidden rounded-lg border border-[#463714] bg-[#0a1428]">
                    <div className="relative h-36 w-full overflow-hidden bg-[#010a13]">
                      <img
                        src={getChampionIconUrl(c.slug)}
                        alt={c.name}
                        className="h-full w-full object-cover object-top"
                      />
                      <span className="absolute right-2 bottom-2 rounded border border-[#785a28] bg-[#010a13]/90 px-2 py-0.5 text-[10px] font-bold text-[#c89b3c]">
                        {ROLE_VI[c.role]}
                      </span>
                    </div>
                    <div className="p-3">
                      <div className="text-sm font-black text-[#f0e6d2]">{c.name}</div>
                      <div className="text-[11px] text-[#a09b8c]">{c.title}</div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* ==================== CUSTOM LOBBY (WAITING PHASE — NO CHAMPION PICKING!) ==================== */}
          {screen === 'LOBBY' && lobbyPhase === 'WAITING' && (
            <div className="mx-auto max-w-5xl space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#785a28] bg-[#0a1428] p-4">
                <div>
                  <h2 className="text-lg font-black text-[#f0e6d2]">{lobbyTitle}</h2>
                  <p className="text-xs text-[#a09b8c]">
                    Mã phòng:{' '}
                    <code className="rounded border border-[#463714] bg-[#010a13] px-1.5 py-0.5 text-[#0ac8b9]">
                      {activeLobbyId}
                    </code>{' '}
                    · Chọn tướng sẽ mở ngay sau khi bấm <strong className="text-[#c89b3c]">BẮT ĐẦU TRẬN</strong>
                  </p>
                </div>
                {isHost && (
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => lobbyRef.current?.send('fill_bots')}
                      className="rounded border border-[#0ac8b9]/60 bg-[#0c2733] px-3.5 py-2 text-xs font-bold text-[#0ac8b9] hover:bg-[#12384a]"
                    >
                      Điền Đủ Bot AI 5v5
                    </button>
                    <button
                      type="button"
                      onClick={() => lobbyRef.current?.send('start_champ_select')}
                      className="rounded border-2 border-[#c89b3c] bg-gradient-to-b from-[#173a54] to-[#0a1e2e] px-6 py-2 text-xs font-black tracking-widest text-[#f0e6d2] uppercase hover:border-[#f0e6d2]"
                    >
                      ▶ BẮT ĐẦU TRẬN
                    </button>
                  </div>
                )}
              </div>

              {/* 5 Blue vs 5 Red Slots (NO champion selector here!) */}
              <div className="grid grid-cols-2 gap-4">
                {(['BLUE', 'RED'] as const).map((team) => (
                  <div
                    key={team}
                    className={`rounded-xl border p-4 ${
                      team === 'BLUE' ? 'border-sky-500/40 bg-[#07182a]' : 'border-rose-500/40 bg-[#1e0b12]'
                    }`}
                  >
                    <h3 className={`mb-3 text-xs font-black tracking-widest uppercase ${team === 'BLUE' ? 'text-sky-400' : 'text-rose-400'}`}>
                      {team === 'BLUE' ? 'ĐỘI XANH (5 VỊ TRÍ)' : 'ĐỘI ĐỎ (5 VỊ TRÍ)'}
                    </h3>
                    <div className="space-y-2">
                      {slots
                        .filter((s) => s.team === team)
                        .map((slot) => (
                          <div
                            key={slot.slotIndex}
                            className="flex items-center justify-between rounded border border-[#1e2d44] bg-[#010a13]/90 px-3 py-2 text-xs"
                          >
                            {slot.occupied ? (
                              <>
                                <div>
                                  <div className="font-bold text-[#f0e6d2]">
                                    {slot.isBot ? '🤖 ' : '👤 '}
                                    {slot.displayName}
                                  </div>
                                  <div className="text-[10px] text-[#a09b8c]">
                                    Vị trí: {LANE_VI[slot.assignedLane as LaneId] ?? slot.assignedLane}
                                    {slot.isBot ? ` · Độ khó: ${BOT_DIFF_VI[slot.botDifficulty as BotDifficulty] ?? slot.botDifficulty}` : ''}
                                  </div>
                                </div>
                                {isHost && slot.isBot && (
                                  <button
                                    type="button"
                                    onClick={() => lobbyRef.current?.send('remove_bot', { slotIndex: slot.slotIndex })}
                                    className="rounded border border-rose-500/40 bg-rose-950/70 px-2 py-1 text-[10px] text-rose-200 hover:bg-rose-900"
                                  >
                                    Xóa Bot
                                  </button>
                                )}
                              </>
                            ) : (
                              <>
                                <span className="text-[#5b5a56]">
                                  Trống ({LANE_VI[slot.assignedLane as LaneId] ?? slot.assignedLane})
                                </span>
                                <div className="flex gap-1.5">
                                  <button
                                    type="button"
                                    onClick={() => lobbyRef.current?.send('switch_slot', { targetSlot: slot.slotIndex })}
                                    className="rounded border border-[#463714] bg-[#0a1428] px-2 py-1 text-[10px] text-[#cdbe91] hover:border-[#c89b3c]"
                                  >
                                    Chuyển vào
                                  </button>
                                  {isHost && (
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setBotSlotTarget(slot.slotIndex);
                                        setBotLane(slot.assignedLane as LaneId);
                                      }}
                                      className="rounded border border-[#785a28] bg-[#1e2328] px-2 py-1 text-[10px] font-bold text-[#c89b3c] hover:border-[#c89b3c]"
                                    >
                                      + Thêm Bot
                                    </button>
                                  )}
                                </div>
                              </>
                            )}
                          </div>
                        ))}
                    </div>
                  </div>
                ))}
              </div>

              {/* Add Bot Config (Difficulty + Lane only; Bot picks champion automatically!) */}
              {botSlotTarget !== null && (
                <div className="flex flex-wrap items-center gap-3 rounded-xl border border-[#c89b3c] bg-[#0a1428] p-4 text-xs">
                  <span className="font-bold text-[#c89b3c]">Thêm Bot AI (Vị trí #{botSlotTarget + 1}):</span>
                  <select
                    value={botDiff}
                    onChange={(e) => setBotDiff(e.target.value as BotDifficulty)}
                    className="rounded border border-[#463714] bg-[#010a13] px-2.5 py-1 text-[#f0e6d2]"
                  >
                    {BOT_DIFFICULTIES.map((d) => (
                      <option key={d} value={d}>
                        Độ khó: {BOT_DIFF_VI[d]}
                      </option>
                    ))}
                  </select>
                  <select
                    value={botLane}
                    onChange={(e) => setBotLane(e.target.value as LaneId)}
                    className="rounded border border-[#463714] bg-[#010a13] px-2.5 py-1 text-[#f0e6d2]"
                  >
                    {LANES.map((l) => (
                      <option key={l} value={l}>
                        Đường: {LANE_VI[l]}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    onClick={() => {
                      lobbyRef.current?.send('add_bot', {
                        slotIndex: botSlotTarget,
                        difficulty: botDiff,
                        lane: botLane,
                      });
                      setBotSlotTarget(null);
                    }}
                    className="rounded border border-[#c89b3c] bg-[#173a54] px-4 py-1 font-black text-[#f0e6d2]"
                  >
                    Xác Nhận
                  </button>
                  <button
                    type="button"
                    onClick={() => setBotSlotTarget(null)}
                    className="rounded border border-[#463714] bg-[#010a13] px-3 py-1 text-[#a09b8c]"
                  >
                    Hủy
                  </button>
                </div>
              )}

              {/* Lobby Chat */}
              <div className="rounded-xl border border-[#463714] bg-[#0a1428]/80 p-3">
                <div className="h-24 space-y-1 overflow-y-auto text-xs">
                  {lobbyChat.map((m, i) => (
                    <div key={i}>
                      <span className="font-bold text-[#0ac8b9]">{m.from}: </span>
                      <span>{m.text}</span>
                    </div>
                  ))}
                </div>
                <form
                  className="mt-2 flex gap-2"
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (!lobbyChatInput.trim()) return;
                    lobbyRef.current?.send('lobby_chat', { text: lobbyChatInput.trim() });
                    setLobbyChatInput('');
                  }}
                >
                  <input
                    type="text"
                    value={lobbyChatInput}
                    onChange={(e) => setLobbyChatInput(e.target.value)}
                    placeholder="Trò chuyện trong phòng chờ..."
                    className="flex-1 rounded border border-[#463714] bg-[#010a13] px-3 py-1 text-xs outline-none focus:border-[#c89b3c]"
                  />
                  <button
                    type="submit"
                    className="rounded border border-[#785a28] bg-[#1e2328] px-3 py-1 text-xs font-bold text-[#f0e6d2]"
                  >
                    Gửi
                  </button>
                </form>
              </div>
            </div>
          )}

          {/* ==================== 1:1 LoL CHAMPION SELECT ==================== */}
          {screen === 'LOBBY' && lobbyPhase === 'CHAMP_SELECT' && (
            <div className="mx-auto flex h-full max-w-6xl flex-col gap-3">
              {/* Top Center Big Countdown Header */}
              <div className="flex items-center justify-between rounded-lg border border-[#785a28] bg-[#0a1428] px-5 py-2.5">
                <span className="text-xs font-black tracking-widest text-sky-400 uppercase">ĐỘI XANH</span>
                <div className="text-center">
                  <div className="text-[11px] font-bold tracking-[0.2em] text-[#cdbe91] uppercase">
                    CHỌN TƯỚNG CỦA BẠN
                  </div>
                  <div className="text-3xl font-black text-[#c89b3c]">{lobbyCountdown}</div>
                </div>
                <span className="text-xs font-black tracking-widest text-rose-400 uppercase">ĐỘI ĐỎ</span>
              </div>

              {/* 3-Column 1:1 LoL Champion Select Layout: Left 5 Blue | Center Grid | Right 5 Red */}
              <div className="grid min-h-0 flex-1 grid-cols-12 gap-3">
                {/* Left 5 Blue Players */}
                <div className="col-span-3 space-y-2">
                  {slots
                    .filter((s) => s.team === 'BLUE')
                    .map((s) => {
                      const ch = champBySlug.get(s.championSlug);
                      const isMe = s.sessionId === mySessionId;
                      return (
                        <div
                          key={s.slotIndex}
                          className={`flex items-center gap-2.5 rounded-lg border p-2 ${
                            isMe
                              ? 'border-[#c89b3c] bg-[#112742] shadow-[0_0_12px_rgba(200,155,60,0.3)]'
                              : 'border-sky-500/30 bg-[#081729]'
                          }`}
                        >
                          <div className="relative h-12 w-12 shrink-0 overflow-hidden rounded-full border-2 border-[#c89b3c] bg-[#010a13]">
                            {s.occupied ? (
                              <img
                                src={getChampionCircleIconUrl(s.championSlug)}
                                alt={ch?.name ?? s.championSlug}
                                onError={(e) => { (e.currentTarget as HTMLImageElement).src = FALLBACK_ICONS.championCircle; }}
                                className="h-full w-full object-cover"
                              />
                            ) : null}
                          </div>
                          <div className="min-w-0 flex-1">
                            <div className="truncate text-xs font-black text-[#f0e6d2]">
                              {s.occupied ? (ch?.name ?? s.championSlug) : 'Trống'}
                            </div>
                            <div className="truncate text-[10px] text-[#a09b8c]">
                              {s.occupied ? s.displayName : LANE_VI[s.assignedLane as LaneId]}
                            </div>
                            {s.occupied && (
                              <div className="mt-0.5 flex flex-wrap items-center gap-1 text-[9px] whitespace-nowrap">
                                <span className="rounded bg-[#010a13] px-1 text-[#0ac8b9]">
                                  {LANE_VI[s.assignedLane as LaneId] ?? s.assignedLane}
                                </span>
                                <img src={getSpellIconUrl(s.spell1)} alt={s.spell1} className="h-4 w-4 rounded border border-[#785a28]" />
                                <img src={getSpellIconUrl(s.spell2)} alt={s.spell2} className="h-4 w-4 rounded border border-[#785a28]" />
                                {s.locked && <span className="font-bold text-emerald-400">✓ Khóa</span>}
                              </div>
                            )}
                          </div>
                        </div>
                      );
                    })}
                </div>

                {/* Center Champion Search + Role Filter + Portrait Grid + Lock In + Spells */}
                <div className="col-span-6 flex flex-col justify-between rounded-xl border border-[#463714] bg-[#0a1428]/90 p-3.5">
                  <div className="space-y-3">
                    {/* Role Filter + Search Bar */}
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap gap-1">
                        <button
                          type="button"
                          onClick={() => setChampRoleFilter('ALL')}
                          className={`rounded border px-2 py-1 text-[10px] font-bold ${
                            champRoleFilter === 'ALL'
                              ? 'border-[#c89b3c] bg-[#1e2d44] text-[#f0e6d2]'
                              : 'border-[#1e2d44] bg-[#010a13] text-[#a09b8c]'
                          }`}
                        >
                          Tất cả
                        </button>
                        {CHAMPION_ROLES.map((r) => (
                          <button
                            key={r}
                            type="button"
                            onClick={() => setChampRoleFilter(r)}
                            className={`rounded border px-2 py-1 text-[10px] font-bold ${
                              champRoleFilter === r
                                ? 'border-[#c89b3c] bg-[#1e2d44] text-[#f0e6d2]'
                                : 'border-[#1e2d44] bg-[#010a13] text-[#a09b8c]'
                            }`}
                          >
                            {ROLE_VI[r]}
                          </button>
                        ))}
                      </div>
                      <input
                        type="text"
                        value={champSearch}
                        onChange={(e) => setChampSearch(e.target.value)}
                        placeholder="Tìm tướng..."
                        className="w-36 rounded border border-[#463714] bg-[#010a13] px-2.5 py-1 text-xs text-[#f0e6d2] outline-none focus:border-[#c89b3c]"
                      />
                    </div>

                    {/* Portrait Grid */}
                    <div className="grid grid-cols-3 gap-2.5">
                      {filteredChampSelect.map((c) => {
                        const selected = mySlot?.championSlug === c.slug;
                        return (
                          <button
                            key={c.slug}
                            type="button"
                            disabled={mySlot?.locked}
                            onClick={() => lobbyRef.current?.send('select_champion', { slug: c.slug })}
                            className={`group overflow-hidden rounded-lg border-2 bg-[#010a13] text-left transition ${
                              selected
                                ? 'border-[#c89b3c] ring-2 ring-[#c89b3c]/50'
                                : 'border-[#27364c] hover:border-[#785a28]'
                            }`}
                          >
                            <div className="relative h-24 w-full overflow-hidden">
                              <img
                                src={getChampionIconUrl(c.slug)}
                                alt={c.name}
                                className="h-full w-full object-cover object-top transition duration-200 group-hover:scale-105"
                              />
                              <span className="absolute top-1 right-1 rounded bg-[#010a13]/85 px-1.5 py-0.5 text-[9px] font-bold text-[#c89b3c]">
                                {ROLE_VI[c.role]}
                              </span>
                            </div>
                            <div className="px-2 py-1.5">
                              <div className="text-xs font-black text-[#f0e6d2]">{c.name}</div>
                              <div className="truncate text-[10px] text-[#a09b8c]">{c.title}</div>
                            </div>
                          </button>
                        );
                      })}
                    </div>

                    {/* Selected Champion Quick Skill Summary */}
                    {selectedChampInfo && (
                      <div className="rounded border border-[#463714] bg-[#010a13]/85 px-3 py-2 text-[11px]">
                        <span className="font-black text-[#c89b3c]">{selectedChampInfo.name}</span>
                        <span className="text-[#a09b8c]"> — {selectedChampInfo.title} · </span>
                        <span className="text-[#0ac8b9]">{ROLE_VI[selectedChampInfo.role]}</span>
                      </div>
                    )}
                  </div>

                  {/* Bottom Center Lock In + D/F Spells */}
                  <div className="mt-3 flex flex-col items-center gap-2.5 border-t border-[#463714] pt-3">
                    <button
                      type="button"
                      disabled={mySlot?.locked}
                      onClick={() => lobbyRef.current?.send('lock_in')}
                      className="rounded border-2 border-[#c89b3c] bg-gradient-to-b from-[#1a4361] to-[#0b2236] px-12 py-2.5 text-sm font-black tracking-[0.18em] text-[#f0e6d2] uppercase shadow-[0_0_20px_rgba(200,155,60,0.35)] transition hover:border-[#f0e6d2] disabled:border-emerald-500 disabled:from-emerald-900 disabled:to-emerald-950"
                    >
                      {mySlot?.locked ? '✓ ĐÃ KHÓA TƯỚNG' : 'KHÓA TƯỚNG'}
                    </button>

                    <div className="flex flex-wrap items-center justify-center gap-3 text-xs">
                      <span className="font-bold text-[#a09b8c]">Phép Bổ Trợ:</span>
                      <label className="flex items-center gap-1.5">
                        <img
                          src={getSpellIconUrl(mySlot?.spell1 ?? 'FLASH')}
                          alt="D"
                          className="h-6 w-6 rounded border border-[#c89b3c]"
                        />
                        <span className="rounded bg-[#1e2328] px-1.5 py-0.5 font-black text-[#c89b3c]">D</span>
                        <select
                          value={mySlot?.spell1 ?? 'FLASH'}
                          onChange={(e) =>
                            lobbyRef.current?.send('select_spells', {
                              spell1: e.target.value as SummonerSpellId,
                              spell2: (mySlot?.spell2 ?? 'HEAL') as SummonerSpellId,
                            })
                          }
                          className="rounded border border-[#463714] bg-[#010a13] px-2 py-1 text-xs font-bold text-[#f0e6d2]"
                        >
                          {SUMMONER_SPELLS.map((sp) => (
                            <option key={sp} value={sp}>
                              {SUMMONER_VI[sp].name}
                            </option>
                          ))}
                        </select>
                      </label>
                      <label className="flex items-center gap-1.5">
                        <img
                          src={getSpellIconUrl(mySlot?.spell2 ?? 'HEAL')}
                          alt="F"
                          className="h-6 w-6 rounded border border-[#0ac8b9]"
                        />
                        <span className="rounded bg-[#1e2328] px-1.5 py-0.5 font-black text-[#0ac8b9]">F</span>
                        <select
                          value={mySlot?.spell2 ?? 'HEAL'}
                          onChange={(e) =>
                            lobbyRef.current?.send('select_spells', {
                              spell1: (mySlot?.spell1 ?? 'FLASH') as SummonerSpellId,
                              spell2: e.target.value as SummonerSpellId,
                            })
                          }
                          className="rounded border border-[#463714] bg-[#010a13] px-2 py-1 text-xs font-bold text-[#f0e6d2]"
                        >
                          {SUMMONER_SPELLS.map((sp) => (
                            <option key={sp} value={sp}>
                              {SUMMONER_VI[sp].name}
                            </option>
                          ))}
                        </select>
                      </label>
                    </div>
                  </div>
                </div>

                {/* Right 5 Red Players */}
                <div className="col-span-3 space-y-2">
                  {slots
                    .filter((s) => s.team === 'RED')
                    .map((s) => {
                      const ch = champBySlug.get(s.championSlug);
                      const isMe = s.sessionId === mySessionId;
                      return (
                        <div
                          key={s.slotIndex}
                          className={`flex flex-row-reverse items-center gap-2.5 rounded-lg border p-2 text-right ${
                            isMe
                              ? 'border-[#c89b3c] bg-[#2a1219] shadow-[0_0_12px_rgba(200,155,60,0.3)]'
                              : 'border-rose-500/30 bg-[#1a0a10]'
                          }`}
                        >
                          <div className="relative h-12 w-12 shrink-0 overflow-hidden rounded-full border-2 border-rose-500/70 bg-[#010a13]">
                            {s.occupied ? (
                              <img
                                src={getChampionCircleIconUrl(s.championSlug)}
                                alt={ch?.name ?? s.championSlug}
                                onError={(e) => { (e.currentTarget as HTMLImageElement).src = FALLBACK_ICONS.championCircle; }}
                                className="h-full w-full object-cover"
                              />
                            ) : null}
                          </div>
                          <div className="min-w-0 flex-1">
                            <div className="truncate text-xs font-black text-[#f0e6d2]">
                              {s.occupied ? (ch?.name ?? s.championSlug) : 'Trống'}
                            </div>
                            <div className="truncate text-[10px] text-[#a09b8c]">
                              {s.occupied ? s.displayName : LANE_VI[s.assignedLane as LaneId]}
                            </div>
                            {s.occupied && (
                              <div className="mt-0.5 flex flex-wrap items-center justify-end gap-1 text-[9px] whitespace-nowrap">
                                {s.locked && <span className="font-bold text-emerald-400">✓ Khóa</span>}
                                <img src={getSpellIconUrl(s.spell1)} alt={s.spell1} className="h-4 w-4 rounded border border-[#785a28]" />
                                <img src={getSpellIconUrl(s.spell2)} alt={s.spell2} className="h-4 w-4 rounded border border-[#785a28]" />
                                <span className="rounded bg-[#010a13] px-1 text-rose-300">
                                  {LANE_VI[s.assignedLane as LaneId] ?? s.assignedLane}
                                </span>
                              </div>
                            )}
                          </div>
                        </div>
                      );
                    })}
                </div>
              </div>
            </div>
          )}

          {/* ==================== 1:1 LoL LOADING SCREEN ==================== */}
          {screen === 'LOBBY' && (lobbyPhase === 'LOADING' || lobbyPhase === 'STARTED') && (
            <div className="mx-auto max-w-5xl space-y-5 text-center">
              <h2 className="text-2xl font-black tracking-[0.22em] text-[#c89b3c] uppercase">ĐANG TẢI TRẬN ĐẤU 5v5...</h2>
              {(['BLUE', 'RED'] as const).map((team) => (
                <div key={team} className="space-y-3">
                  <div className="grid grid-cols-5 gap-3">
                    {slots
                      .filter((s) => s.occupied && s.team === team)
                      .map((s) => {
                        const ch = champBySlug.get(s.championSlug);
                        return (
                          <div
                            key={s.slotIndex}
                            className={`overflow-hidden rounded-lg border-2 bg-[#0a1428] ${
                              team === 'BLUE' ? 'border-sky-400/75' : 'border-rose-500/75'
                            }`}
                          >
                            <img
                              src={getChampionIconUrl(s.championSlug)}
                              alt={ch?.name ?? s.championSlug}
                              className="h-32 w-full object-cover object-top"
                            />
                            <div className="p-2.5">
                              <div className="text-sm font-black text-[#f0e6d2]">{ch?.name ?? s.championSlug}</div>
                              <div className="truncate text-[11px] text-[#cdbe91]">{s.displayName}</div>
                              <div className="mt-1 text-[10px] text-[#a09b8c]">
                                {LANE_VI[s.assignedLane as LaneId]} · {SUMMONER_VI[s.spell1 as SummonerSpellId]?.name}/
                                {SUMMONER_VI[s.spell2 as SummonerSpellId]?.name}
                              </div>
                            </div>
                          </div>
                        );
                      })}
                  </div>
                  {team === 'BLUE' && <div className="text-xl font-black tracking-[0.3em] text-[#c89b3c]">VS</div>}
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Right Friends & Social Sidebar (1:1 LoL Client) */}
        <aside className="col-span-3 flex flex-col border-l border-[#463714] bg-[#010a13] p-4 text-xs">
          <h3 className="border-b border-[#463714] pb-2 font-black tracking-widest text-[#c89b3c] uppercase">
            Danh Sách Bạn Bè
          </h3>
          <div className="mt-2.5 flex gap-1.5">
            <input
              type="text"
              value={addFriendName}
              onChange={(e) => setAddFriendName(e.target.value)}
              placeholder="Thêm bạn (tên tài khoản)..."
              className="min-w-0 flex-1 rounded border border-[#463714] bg-[#0a1428] px-2 py-1.5 text-[#f0e6d2] outline-none focus:border-[#c89b3c]"
            />
            <button
              type="button"
              onClick={sendFriendRequest}
              className="rounded border border-[#785a28] bg-[#1e2328] px-2.5 py-1.5 font-bold text-[#c89b3c] hover:border-[#c89b3c]"
            >
              + Thêm
            </button>
          </div>
          {friendMsg && <div className="mt-1.5 text-[11px] text-[#0ac8b9]">{friendMsg}</div>}

          <div className="mt-3 flex-1 space-y-2 overflow-y-auto">
            {friends.length === 0 && (
              <div className="text-[#5b5a56]">Chưa có bạn bè. Nhập tên tài khoản để gửi lời mời kết bạn.</div>
            )}
            {friends.map((f) => {
              const liveStatus = onlineMap[f.user.id] ?? 'OFFLINE';
              const isOnline = liveStatus !== 'OFFLINE';
              return (
                <div
                  key={f.relationId}
                  className="flex items-center justify-between rounded border border-[#1e2d44] bg-[#0a1428] px-2.5 py-2"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span className={`h-2 w-2 rounded-full ${isOnline ? 'bg-emerald-400' : 'bg-slate-600'}`} />
                      <span className="truncate font-bold text-[#f0e6d2]">{f.user.displayName}</span>
                    </div>
                    <div className="text-[10px] text-[#a09b8c]">
                      @{f.user.username} · {f.status === 'PENDING' ? 'Chờ xác nhận' : statusVi(liveStatus)}
                    </div>
                  </div>
                  {f.incoming ? (
                    <div className="flex gap-1">
                      <button
                        type="button"
                        onClick={() => respondFriend(f.relationId, 'ACCEPT')}
                        className="rounded bg-emerald-600 px-2 py-0.5 text-[10px] font-bold text-white"
                      >
                        Đồng ý
                      </button>
                      <button
                        type="button"
                        onClick={() => respondFriend(f.relationId, 'DECLINE')}
                        className="rounded bg-rose-900 px-2 py-0.5 text-[10px] text-rose-200"
                      >
                        Từ chối
                      </button>
                    </div>
                  ) : (
                    f.status === 'ACCEPTED' &&
                    isOnline &&
                    screen === 'LOBBY' &&
                    lobbyPhase === 'WAITING' && (
                      <button
                        type="button"
                        onClick={() =>
                          socialRef.current?.send('invite_to_lobby', {
                            targetUserId: f.user.id,
                            lobbyId: activeLobbyId,
                            lobbyName: lobbyTitle,
                            password: activeLobbyPassword,
                          })
                        }
                        className="rounded border border-[#785a28] bg-[#1e2328] px-2 py-0.5 text-[10px] font-bold text-[#c89b3c]"
                      >
                        Mời vào phòng
                      </button>
                    )
                  )}
                </div>
              );
            })}
          </div>
        </aside>
      </div>

      {/* Match Found Popup (Accept / Decline) */}
      {matchOffer && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#010a13]/85 backdrop-blur-xs">
          <div className="w-[420px] rounded-xl border-2 border-[#c89b3c] bg-[#0a1428] p-7 text-center shadow-[0_0_40px_rgba(200,155,60,0.3)]">
            <div className="text-xs font-bold tracking-[0.25em] text-[#0ac8b9] uppercase">Đấu Trường 5v5</div>
            <h2 className="mt-1 text-2xl font-black tracking-wider text-[#f0e6d2]">TRẬN ĐẤU ĐÃ TÌM THẤY!</h2>
            <p className="mt-2 text-xs text-[#cdbe91]">
              Đã sẵn sàng: {matchOffer.acceptedCount} / {matchOffer.totalPlayers} người chơi
            </p>
            <div className="mt-6 flex gap-3">
              <button
                type="button"
                onClick={() => {
                  if (!safeSendSocial('queue_respond', { offerId: matchOffer.offerId, accept: true })) {
                    setMatchOffer(null);
                    setInQueue(false);
                  }
                }}
                className="flex-1 rounded border-2 border-[#0ac8b9] bg-[#0c3542] py-2.5 text-sm font-black tracking-widest text-[#f0e6d2] uppercase hover:bg-[#114a5c]"
              >
                CHẤP NHẬN
              </button>
              <button
                type="button"
                onClick={() => {
                  safeSendSocial('queue_respond', { offerId: matchOffer.offerId, accept: false });
                  setMatchOffer(null);
                  setInQueue(false);
                }}
                className="flex-1 rounded border border-rose-500/60 bg-rose-950/80 py-2.5 text-sm font-bold text-rose-200 uppercase hover:bg-rose-900"
              >
                TỪ CHỐI
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Realtime Friend Lobby Invite Popup */}
      {pendingInvite && (
        <div className="fixed right-5 bottom-5 z-50 w-80 rounded-xl border-2 border-[#c89b3c] bg-[#0a1428] p-4 shadow-2xl">
          <div className="text-xs font-black text-[#c89b3c]">Lời Mời Vào Phòng</div>
          <p className="mt-1 text-xs text-[#f0e6d2]">
            <strong>{pendingInvite.fromName}</strong> mời bạn tham gia <strong>{pendingInvite.lobbyName}</strong>.
          </p>
          <div className="mt-3 flex gap-2 text-xs">
            <button
              type="button"
              onClick={() => {
                enterLobby(pendingInvite.lobbyId, pendingInvite.password);
                setPendingInvite(null);
              }}
              className="flex-1 rounded border border-[#0ac8b9] bg-[#0c3542] py-1.5 font-bold text-[#f0e6d2]"
            >
              Tham Gia
            </button>
            <button
              type="button"
              onClick={() => setPendingInvite(null)}
              className="flex-1 rounded border border-[#463714] bg-[#010a13] py-1.5 text-[#a09b8c]"
            >
              Bỏ Qua
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
