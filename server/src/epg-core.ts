import { normalize } from './text.js';

export interface Programme {
  start: number;
  stop: number;
  title: string;
  sub?: string;
  desc?: string;
}

const KEEP_BEFORE_MS = 2 * 60 * 60 * 1000;
const KEEP_AFTER_MS = 48 * 60 * 60 * 1000;

/**
 * Key used to match guide channels with playlist channels by name:
 * "São Paulo/SP  Globo HD" / "Rede Globo (1080p)" / "TV Globo" -> "globo".
 */
export function epgKey(name: string): string {
  return normalize(name)
    .replace(/^[^/]+\/[a-z]{2}\s+/, '') // "São Paulo/SP  " prefix (operator guides)
    .replace(/\([^)]*\)|\[[^\]]*\]/g, ' ')
    .replace(/[³²¹]/g, ' ')
    .replace(/\b(hd|fhd|uhd|sd|4k|h\.?265|hevc)\b/g, ' ')
    .replace(/^\s*(the|tv|rede|canal)\s+/, '')
    .replace(/\s+(tv|channel|brasil|brazil)\s*$/, '')
    .replace(/[^a-z0-9]+/g, '');
}

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
export function decodeXml(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (m, e: string) => {
    if (e[0] === '#') {
      const code = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(code) ? String.fromCodePoint(code) : m;
    }
    return ENTITIES[e] ?? m;
  });
}

/** "20261208153800 -0300" -> epoch ms */
export function parseXmltvTime(s: string): number {
  const m = s.trim().match(/^(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})?\s*([+-]\d{4})?/);
  if (!m) return NaN;
  const [, y, mo, d, h, mi, se = '00', tz = '+0000'] = m;
  const utc = Date.UTC(+y, +mo - 1, +d, +h, +mi, +se);
  const sign = tz[0] === '-' ? -1 : 1;
  const offset = sign * (Number(tz.slice(1, 3)) * 60 + Number(tz.slice(3, 5))) * 60_000;
  return utc - offset;
}

const tagText = (xml: string, tag: string) => {
  const m = xml.match(new RegExp(`<${tag}\\b[^>]*>([\\s\\S]*?)</${tag}>`));
  return m ? decodeXml(m[1].trim()) : undefined;
};
const attr = (head: string, name: string) => head.match(new RegExp(`\\b${name}="([^"]*)"`))?.[1];

/**
 * Incremental XMLTV scanner: push text chunks, it calls back for each <channel> and <programme>.
 * Only the window [now-2h, now+48h] of programmes is kept.
 */
export function xmltvScanner(
  onChannel: (id: string, names: string[]) => void,
  onProgramme: (channel: string, p: Programme) => void,
  now = Date.now(),
): { push: (chunk: string) => void; end: () => void } {
  // Linear scan: a cursor walks the buffer (no copy per element) and the next <channel>/<programme>
  // positions are remembered, so a whole guide pushed at once (browser) costs O(n), not O(n²).
  let buf = '';
  let pos = 0;
  /** Next tag positions at or after pos; -2 = unknown (search again), -1 = none left in buf. */
  let nextC = -2;
  let nextP = -2;
  const keepTail = (from: number) => {
    buf = buf.slice(from);
    pos = 0;
    nextC = nextP = -2;
  };
  const flush = (final: boolean) => {
    for (;;) {
      if (nextC !== -1 && nextC < pos) nextC = buf.indexOf('<channel ', pos);
      if (nextP !== -1 && nextP < pos) nextP = buf.indexOf('<programme ', pos);
      const start = nextC < 0 ? nextP : nextP < 0 ? nextC : Math.min(nextC, nextP);
      if (start < 0) {
        // Keep a few chars: a tag may be split across chunks.
        if (final) keepTail(buf.length);
        else keepTail(Math.max(pos, buf.length - 16));
        return;
      }
      const isProg = start === nextP;
      const close = isProg ? '</programme>' : '</channel>';
      const end = buf.indexOf(close, start);
      if (end < 0) {
        keepTail(start);
        return;
      }
      const el = buf.slice(start, end + close.length);
      pos = end + close.length;
      const head = el.slice(0, el.indexOf('>') + 1);
      if (isProg) {
        const channel = attr(head, 'channel');
        const startMs = parseXmltvTime(attr(head, 'start') ?? '');
        const stopMs = parseXmltvTime(attr(head, 'stop') ?? '') || startMs + 30 * 60_000;
        if (!channel || !Number.isFinite(startMs)) continue;
        if (stopMs < now - KEEP_BEFORE_MS || startMs > now + KEEP_AFTER_MS) continue;
        const title = tagText(el, 'title');
        if (!title) continue;
        const desc = tagText(el, 'desc');
        onProgramme(decodeXml(channel), {
          start: startMs,
          stop: stopMs,
          title,
          sub: tagText(el, 'sub-title'),
          desc: desc && desc.length > 400 ? `${desc.slice(0, 397)}…` : desc,
        });
      } else {
        const id = attr(head, 'id');
        if (!id) continue;
        const names = [...el.matchAll(/<display-name\b[^>]*>([\s\S]*?)<\/display-name>/g)].map((m) => decodeXml(m[1].trim()));
        onChannel(decodeXml(id), names);
      }
    }
  };
  return {
    push(chunk: string) {
      buf += chunk;
      nextC = nextP = -2;
      flush(false);
    },
    end() {
      flush(true);
    },
  };
}
