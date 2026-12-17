/**
 * Decides whether a browser origin may call the API.
 *
 * - Origins listed in CORS_ORIGIN are always allowed.
 * - Outside production, private-network origins (localhost, 127.x, 10.x, 192.168.x, 172.16-31.x, *.local)
 *   are allowed on any port, so a tablet or phone on the shop Wi-Fi can use the API running on the shop computer.
 * - Production only allows the explicit list (plus requests without an Origin header, e.g. curl / health checks).
 */
const PRIVATE_HOST = /^(localhost|127\.\d+\.\d+\.\d+|\[::1\]|10\.\d+\.\d+\.\d+|192\.168\.\d+\.\d+|172\.(1[6-9]|2\d|3[01])\.\d+\.\d+|[\w-]+\.local)$/i;

export function isPrivateNetworkOrigin(origin: string): boolean {
  try {
    const url = new URL(origin);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return false;
    return PRIVATE_HOST.test(url.hostname);
  } catch {
    return false;
  }
}

export function isAllowedOrigin(
  origin: string | undefined,
  configured: string[],
  isProduction: boolean,
): boolean {
  if (!origin) return true; // same-origin, curl, health probes
  const list = configured.map((item) => item.trim()).filter(Boolean);
  if (list.includes('*') || list.includes(origin)) return true;
  return !isProduction && isPrivateNetworkOrigin(origin);
}
