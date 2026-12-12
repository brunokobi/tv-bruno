import { fileURLToPath } from 'node:url';

const list = (v: string | undefined, fallback = '') =>
  (v ?? fallback)
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

export const config = {
  port: Number(process.env.PORT ?? 8787),
  /** Where lists.json and uploaded playlists live. */
  dataDir: process.env.DATA_DIR ?? fileURLToPath(new URL('../../data', import.meta.url)),
  /** Seed for the very first run only (afterwards lists are managed in the UI): iptv-org countries. */
  countries: list(process.env.COUNTRIES, 'br').map((c) => c.toLowerCase()),
  /** Seed for the very first run only: extra M3U URLs ("Nome|URL" names the list). */
  extraPlaylists: list(process.env.EXTRA_PLAYLISTS),
  /** Private-network sources allowed anyway (antenna tuner / Tvheadend): IPs, CIDRs or hostnames. */
  lanSources: list(process.env.LAN_SOURCES),
  /** When set, adding/editing/removing lists requires "Authorization: Bearer <token>". */
  adminToken: process.env.ADMIN_TOKEN ?? '',
  refreshHours: Number(process.env.REFRESH_HOURS ?? 6),
  healthMinutes: Number(process.env.HEALTH_MINUTES ?? 120),
  probeConcurrency: Number(process.env.PROBE_CONCURRENCY ?? 16),
  /** Lists with more entries than this are not probed (status stays "unknown"). */
  probeMax: Number(process.env.PROBE_MAX ?? 3000),
  /** Program guides (XMLTV) registered on the very first run. */
  epgSeed: list(
    process.env.EPG_URLS,
    'https://epgshare01.online/epgshare01/epg_ripper_BR2.xml.gz,https://epgshare01.online/epgshare01/epg_ripper_BR1.xml.gz',
  ),
  /** Max size of a playlist file (download or upload), in MB. */
  maxListBytes: Number(process.env.MAX_LIST_MB ?? 300) * 1024 * 1024,
  webDist: process.env.WEB_DIST ?? fileURLToPath(new URL('../../web/dist', import.meta.url)),
};
