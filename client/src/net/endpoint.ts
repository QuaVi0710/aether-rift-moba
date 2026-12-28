/**
 * Resolves the Colyseus WebSocket endpoint cleanly for both local Vite dev
 * (client on :5173, backend on :2567) and single-host HTTPS production (Render/Cloudflare).
 */
export function getWsEndpoint(): string {
  const envUrl = (import.meta as unknown as { env?: Record<string, string | undefined> }).env?.VITE_WS_URL;
  if (envUrl) return envUrl;
  const proto = window.location.protocol === 'https:' ? 'wss' : 'ws';
  if (window.location.port === '5173' || window.location.port === '5174') {
    return `${proto}://${window.location.hostname}:2567`;
  }
  return `${proto}://${window.location.host}`;
}

export function getAdminUrl(): string {
  if (window.location.port === '5173') {
    return `http://${window.location.hostname}:5174`;
  }
  return '/admin/';
}
