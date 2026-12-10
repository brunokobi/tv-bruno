import { DEFAULT_UA } from './net.js';

import { parseYouTube } from './youtube-core.js';

export * from './youtube-core.js';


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
