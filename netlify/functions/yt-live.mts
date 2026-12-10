/**
 * Netlify Function: which video is live right now on a YouTube channel?
 * The web build has no server; YouTube's "live_stream?channel=" embed is unreliable,
 * so the player asks this function for the live video id and embeds that video.
 * Only YouTube channel pages are fetched (no other URLs, no video goes through here).
 *
 *   GET /api/yt-live?c=UCxxxx,@handle,...   ->  { "UCxxxx": "videoId" | null, ... }
 */
const UA = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36';
const CHANNEL = /^UC[\w-]{22}$/;
const HANDLE = /^@[\w.-]{2,100}$/;

async function liveId(key: string): Promise<string | null> {
  const url = CHANNEL.test(key) ? `https://www.youtube.com/channel/${key}/live` : `https://www.youtube.com/${key}/live`;
  try {
    const res = await fetch(url, {
      headers: { 'User-Agent': UA, 'Accept-Language': 'pt-BR', Cookie: 'CONSENT=YES+1' },
      signal: AbortSignal.timeout(8000),
    });
    const html = await res.text();
    const canon = html.match(/<link rel="canonical" href="https:\/\/www\.youtube\.com\/watch\?v=([\w-]{11})"/)?.[1];
    const live = /"isLiveContent":true/.test(html) && !/"isUpcoming":true/.test(html);
    const embeddable = !/"playableInEmbed":false/.test(html);
    return canon && live && embeddable ? canon : null;
  } catch {
    return null;
  }
}

export default async (req: Request) => {
  const keys = [...new Set((new URL(req.url).searchParams.get('c') ?? '').split(',').map((k) => k.trim()))]
    .filter((k) => CHANNEL.test(k) || HANDLE.test(k))
    .slice(0, 40);
  if (!keys.length) return Response.json({ error: 'informe c=UC… ou @handle' }, { status: 400 });
  const out: Record<string, string | null> = {};
  // A few at a time: YouTube may throttle bursts.
  for (let i = 0; i < keys.length; i += 6) {
    const part = keys.slice(i, i + 6);
    const ids = await Promise.all(part.map(liveId));
    part.forEach((k, j) => (out[k] = ids[j]));
  }
  return Response.json(out, { headers: { 'Cache-Control': 'public, max-age=60', 'Netlify-CDN-Cache-Control': 'public, max-age=120' } });
};

export const config = { path: '/api/yt-live' };
