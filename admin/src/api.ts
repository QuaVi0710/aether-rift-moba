import type { ChampionConfig, ItemConfig, SkillConfig } from '@moba/shared';

export type AdminSkill = SkillConfig & { id: string; championId: string | null };
export type AdminChampion = ChampionConfig & { id: string; skills: AdminSkill[] };
export type AdminItem = ItemConfig & { id: string };

export interface PublishEntry {
  version: number;
  publishedAt: string;
  notes: string | null;
  publishedBy: string;
}

export interface AdminOverview {
  configVersion: number;
  publishedAt: string;
  champions: AdminChampion[];
  skills: AdminSkill[];
  items: AdminItem[];
  publishes: PublishEntry[];
}

export interface AdminUser {
  id: string;
  username: string;
  email: string;
  displayName: string;
  role: string;
}

const TOKEN_KEY = 'aether_admin_token';

export function getStoredToken(): string | null {
  return localStorage.getItem(TOKEN_KEY);
}

export function setStoredToken(token: string | null) {
  if (token) localStorage.setItem(TOKEN_KEY, token);
  else localStorage.removeItem(TOKEN_KEY);
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const token = getStoredToken();
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(init.headers as Record<string, string> | undefined),
  };
  if (token) headers.Authorization = `Bearer ${token}`;

  const res = await fetch(path, { ...init, headers });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || `HTTP ${res.status}`);
  }
  return data as T;
}

export const adminApi = {
  login: (email: string, password: string) =>
    request<{ user: AdminUser; token: string }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    }),
  me: () => request<{ user: AdminUser }>('/api/auth/me'),
  overview: () => request<AdminOverview>('/api/admin/overview'),

  createChampion: (payload: ChampionConfig) =>
    request<{ champion: AdminChampion }>('/api/admin/champions', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  updateChampion: (id: string, payload: ChampionConfig) =>
    request<{ champion: AdminChampion }>(`/api/admin/champions/${id}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),
  deleteChampion: (id: string) =>
    request<{ deleted: boolean }>(`/api/admin/champions/${id}`, { method: 'DELETE' }),

  createSkill: (payload: SkillConfig) =>
    request<{ skill: AdminSkill }>('/api/admin/skills', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  updateSkill: (id: string, payload: SkillConfig) =>
    request<{ skill: AdminSkill }>(`/api/admin/skills/${id}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),
  deleteSkill: (id: string) =>
    request<{ deleted: boolean }>(`/api/admin/skills/${id}`, { method: 'DELETE' }),

  createItem: (payload: ItemConfig) =>
    request<{ item: AdminItem }>('/api/admin/items', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  updateItem: (id: string, payload: ItemConfig) =>
    request<{ item: AdminItem }>(`/api/admin/items/${id}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),
  deleteItem: (id: string) =>
    request<{ deleted: boolean }>(`/api/admin/items/${id}`, { method: 'DELETE' }),

  publish: (notes: string) =>
    request<{ ok: boolean; version: number; publishedAt: string; champions: number; items: number }>(
      '/api/admin/publish',
      { method: 'POST', body: JSON.stringify({ notes }) },
    ),
};
