import { useEffect } from 'react';

type Dir = 'up' | 'down' | 'left' | 'right';
const KEYS: Record<string, Dir> = { ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right' };

const center = (r: DOMRect) => ({ x: r.left + r.width / 2, y: r.top + r.height / 2 });

/** Picks the closest [data-nav] element in a direction, favouring the same row/column. */
function findNext(from: HTMLElement, items: HTMLElement[], dir: Dir): HTMLElement | null {
  const a = from.getBoundingClientRect();
  const ac = center(a);
  let best: HTMLElement | null = null;
  let bestScore = Infinity;

  for (const el of items) {
    if (el === from) continue;
    const r = el.getBoundingClientRect();
    const c = center(r);
    const dx = c.x - ac.x;
    const dy = c.y - ac.y;
    let score: number;
    if (dir === 'right' || dir === 'left') {
      const ahead = dir === 'right' ? r.left >= a.right - 4 : r.right <= a.left + 4;
      if (!ahead) continue;
      score = Math.abs(dx) + Math.abs(dy) * 3;
    } else {
      const ahead = dir === 'down' ? r.top >= a.bottom - 4 : r.bottom <= a.top + 4;
      if (!ahead) continue;
      score = Math.abs(dy) + Math.abs(dx) * 2;
    }
    if (score < bestScore) {
      bestScore = score;
      best = el;
    }
  }
  return best;
}

/** D-pad / arrow-key navigation for TV remotes across every element marked with `data-nav`. */
export function useSpatialNav() {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const dir = KEYS[e.key];
      if (!dir || document.fullscreenElement) return;
      const active = document.activeElement as HTMLElement | null;
      if (active?.tagName === 'INPUT' && (dir === 'left' || dir === 'right')) return;

      // A modal layer (player, drawers) keeps the focus inside it.
      const scopes = document.querySelectorAll<HTMLElement>('[data-nav-scope], .chakra-modal__content');
      const root: ParentNode = scopes[scopes.length - 1] ?? document;
      const items = [...root.querySelectorAll<HTMLElement>('[data-nav]')].filter(
        (el) => el.offsetParent !== null && !el.hasAttribute('disabled'),
      );
      if (!items.length) return;
      e.preventDefault();

      if (!active || !items.includes(active)) {
        (items.find((el) => el.hasAttribute('data-nav-start')) ?? items.find((el) => el.closest('[data-nav-grid]')) ?? items[0]).focus();
        return;
      }
      let next = findNext(active, items, dir);
      // Entering the side menu lands on the current section.
      if (next?.hasAttribute('data-nav-rail') && !active.hasAttribute('data-nav-rail')) {
        next = items.find((el) => el.hasAttribute('data-nav-rail') && el.getAttribute('aria-current')) ?? next;
      }
      if (next) {
        next.focus({ preventScroll: true });
        next.scrollIntoView({ block: next.closest('[data-nav-grid]') ? 'center' : 'nearest', inline: 'nearest', behavior: 'smooth' });
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
}
