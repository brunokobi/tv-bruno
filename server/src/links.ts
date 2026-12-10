import { existsSync } from 'node:fs';
import { readFile, writeFile } from 'node:fs/promises';
import type { ListRepository, PlaylistConfig } from './lists.js';
import { parseM3U } from './m3u.js';

export interface LinkEntry {
  name: string;
  url: string;
  group: string;
  logo: string;
}

const clean = (s: string) => s.replace(/[\r\n"]/g, ' ').replace(/\s+/g, ' ').trim();

/**
 * "Meus links": single channels (YouTube or stream URLs) added one by one in the UI.
 * Stored as a regular uploaded M3U so the catalog treats it like any other list.
 */
export class LinksService {
  constructor(private readonly repo: ListRepository) {}

  list(): PlaylistConfig | undefined {
    return this.repo.all().find((l) => l.role === 'links');
  }

  private async ensure(): Promise<PlaylistConfig> {
    const found = this.list();
    if (found) return found;
    const list = await this.repo.add({ name: 'Meus links', type: 'file', role: 'links' });
    await writeFile(this.repo.uploadPath(list.id), '#EXTM3U\n', 'utf8');
    return list;
  }

  async all(): Promise<LinkEntry[]> {
    const list = this.list();
    if (!list || !existsSync(this.repo.uploadPath(list.id))) return [];
    return parseM3U(await readFile(this.repo.uploadPath(list.id), 'utf8')).map((e) => ({
      name: e.name,
      url: e.url,
      group: e.attrs['group-title'] ?? '',
      logo: e.attrs['tvg-logo'] ?? '',
    }));
  }

  private async write(list: PlaylistConfig, entries: LinkEntry[]) {
    const lines = ['#EXTM3U'];
    for (const e of entries) {
      lines.push(`#EXTINF:-1 tvg-logo="${clean(e.logo)}" group-title="${clean(e.group) || 'Meus links'}",${clean(e.name)}`, e.url);
    }
    await writeFile(this.repo.uploadPath(list.id), lines.join('\n') + '\n', 'utf8');
  }

  /** Adds (or renames, when the URL is already there) a link. Returns the list id to reload. */
  async add(entry: LinkEntry): Promise<string> {
    const list = await this.ensure();
    const entries = (await this.all()).filter((e) => e.url !== entry.url);
    entries.push(entry);
    await this.write(list, entries);
    return list.id;
  }

  async remove(index: number): Promise<string | null> {
    const list = this.list();
    if (!list) return null;
    const entries = await this.all();
    if (index < 0 || index >= entries.length) return null;
    entries.splice(index, 1);
    await this.write(list, entries);
    return list.id;
  }
}
