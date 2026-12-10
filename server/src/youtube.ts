import { DEFAULT_UA } from './net.js';

/**
 * YouTube sources are played with YouTube's official embedded player.
 * Accepted in playlists:
 *   https://www.youtube.com/channel/UC…/live   (current live of a channel)
 *   https://www.youtube.com/@handle/live
 *   https://www.youtube.com/watch?v=ID · https://youtu.be/ID · https://www.youtube.com/live/ID
 */
export type YouTubeRef = { type: 'video'; id: string } | { type: 'live'; url: string };

const HOSTS = /^(www\.|m\.)?(youtube\.com|youtu\.be|youtube-nocookie\.com)$/i;
const VIDEO_ID = /^[\w-]{11}$/;

export function parseYouTube(raw: string): YouTubeRef | null {
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    return null;
  }
  if (!/^https?:$/.test(u.protocol) || !HOSTS.test(u.hostname)) return null;
  const parts = u.pathname.split('/').filter(Boolean);
  if (/youtu\.be$/i.test(u.hostname)) return VIDEO_ID.test(parts[0] ?? '') ? { type: 'video', id: parts[0] } : null;
  const v = u.searchParams.get('v');
  if (parts[0] === 'watch' && v && VIDEO_ID.test(v)) return { type: 'video', id: v };
  if ((parts[0] === 'live' || parts[0] === 'embed') && VIDEO_ID.test(parts[1] ?? '')) return { type: 'video', id: parts[1] };
  if (parts[0] === 'channel' && /^UC[\w-]{22}$/.test(parts[1] ?? '')) {
    return { type: 'live', url: `https://www.youtube.com/channel/${parts[1]}/live` };
  }
  if ((parts[0] === 'c' || parts[0] === 'user') && /^[\w.-]{2,100}$/.test(parts[1] ?? '')) {
    return { type: 'live', url: `https://www.youtube.com/${parts[0]}/${parts[1]}/live` };
  }
  if (parts[0]?.startsWith('@') && /^@[\w.-]{2,100}$/.test(parts[0])) {
    return { type: 'live', url: `https://www.youtube.com/${parts[0]}/live` };
  }
  return null;
}

export const isYouTube = (url: string) => parseYouTube(url) !== null;

const cache = new Map<string, { id: string | null; at: number }>();
const TTL = 2 * 60 * 1000;

/** Video id currently live on a channel (null when the channel is not live), cached 2 min. */
export async function resolveYouTube(raw: string): Promise<string | null> {
  const ref = parseYouTube(raw);
  if (!ref) return null;
  if (ref.type === 'video') return ref.id;
  const hit = cache.get(ref.url);
  if (hit && Date.now() - hit.at < TTL) return hit.id;
  let id: string | null = null;
  try {
    const res = await fetch(ref.url, {
      headers: { 'User-Agent': DEFAULT_UA, 'Accept-Language': 'pt-BR', Cookie: 'CONSENT=YES+1' },
      signal: AbortSignal.timeout(15_000),
    });
    const html = await res.text();
    const canon = html.match(/<link rel="canonical" href="https:\/\/www\.youtube\.com\/watch\?v=([\w-]{11})"/)?.[1];
    const live = /"isLiveContent":true/.test(html) && !/"isUpcoming":true/.test(html);
    const embeddable = !/"playableInEmbed":false/.test(html);
    id = canon && live && embeddable ? canon : null;
  } catch {
    id = hit?.id ?? null;
  }
  cache.set(ref.url, { id, at: Date.now() });
  return id;
}
