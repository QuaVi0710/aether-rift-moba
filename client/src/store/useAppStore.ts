import { create } from 'zustand';
import type { SummonerSpellId, TeamId } from '@moba/shared';

export type AppScreen = 'AUTH' | 'HUB' | 'LOBBY' | 'IN_GAME';

export interface AuthUser {
  id: string;
  username: string;
  email: string;
  displayName: string;
  role: string;
}

export interface MatchJoinConfig {
  matchRoomId?: string;
  userId?: string;
  name: string;
  championSlug: string;
  team?: TeamId;
  spell1?: SummonerSpellId;
  spell2?: SummonerSpellId;
}

export interface LobbyInviteNotice {
  fromName: string;
  lobbyId: string;
  lobbyName: string;
  password: string;
}

export interface ChatMsg {
  id: number;
  from: string;
  team?: string;
  channel: 'TEAM' | 'ALL';
  text: string;
}

export interface MatchParticipantSummary {
  id: string;
  name: string;
  team: string;
  championSlug: string;
  isBot: boolean;
  kills: number;
  deaths: number;
  assists: number;
  cs: number;
  gold: number;
  damageDealt: number;
}

interface AppStoreState {
  screen: AppScreen;
  user: AuthUser | null;
  token: string | null;
  activeLobbyId: string | null;
  activeLobbyPassword: string;
  matchJoin: MatchJoinConfig | null;
  pendingInvite: LobbyInviteNotice | null;
  inGameChat: ChatMsg[];
  chatInputOpen: boolean;
  matchSummary: MatchParticipantSummary[];

  setAuth: (user: AuthUser, token: string) => void;
  logout: () => void;
  enterHub: () => void;
  enterLobby: (lobbyId: string, password?: string) => void;
  enterMatch: (cfg: MatchJoinConfig) => void;
  setPendingInvite: (inv: LobbyInviteNotice | null) => void;
  pushInGameChat: (msg: Omit<ChatMsg, 'id'>) => void;
  setChatInputOpen: (open: boolean) => void;
  setMatchSummary: (rows: MatchParticipantSummary[]) => void;
}

let chatSeq = 1;

export const useAppStore = create<AppStoreState>((set) => ({
  screen: 'AUTH',
  user: null,
  token: null,
  activeLobbyId: null,
  activeLobbyPassword: '',
  matchJoin: null,
  pendingInvite: null,
  inGameChat: [],
  chatInputOpen: false,
  matchSummary: [],

  setAuth: (user, token) => set({ user, token, screen: 'HUB' }),
  logout: () => set({ user: null, token: null, activeLobbyId: null, matchJoin: null, screen: 'AUTH' }),
  enterHub: () => set({ screen: 'HUB', activeLobbyId: null, matchJoin: null, inGameChat: [], chatInputOpen: false }),
  enterLobby: (lobbyId, password = '') => set({ screen: 'LOBBY', activeLobbyId: lobbyId, activeLobbyPassword: password, pendingInvite: null }),
  enterMatch: (cfg) => set({ screen: 'IN_GAME', matchJoin: cfg, activeLobbyId: null, inGameChat: [], matchSummary: [] }),
  setPendingInvite: (pendingInvite) => set({ pendingInvite }),
  pushInGameChat: (msg) =>
    set((s) => ({
      inGameChat: [...s.inGameChat.slice(-30), { ...msg, id: chatSeq++ }],
    })),
  setChatInputOpen: (chatInputOpen) => set({ chatInputOpen }),
  setMatchSummary: (matchSummary) => set({ matchSummary }),
}));
