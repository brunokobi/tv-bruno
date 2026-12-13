import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { copyFile, mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';

export interface PlaylistConfig {
  id: string;
  name: string;
  type: 'url' | 'file';
  url: string | null;
  enabled: boolean;
  createdAt: string;
  /** 'links': the editable "Meus links" list (single channels added in the UI). */
  role?: 'links';
}

/** Persists the user's playlists in DATA_DIR/lists.json (+ uploaded files in DATA_DIR/uploads). */
export class ListRepository {
  private lists: PlaylistConfig[] = [];

  constructor(private readonly dataDir: string) {}

  private get file() {
    return path.join(this.dataDir, 'lists.json');
  }

  uploadPath(id: string) {
    return path.join(this.dataDir, 'uploads', `${id}.m3u`);
  }

  /** Last good download of a URL list. */
  cachePath(id: string) {
    return path.join(this.dataDir, 'cache', `${id}.m3u`);
  }

  /** File the catalog reads for this list. */
  filePath(list: PlaylistConfig) {
    return list.type === 'file' ? this.uploadPath(list.id) : this.cachePath(list.id);
  }

  tempPath() {
    return path.join(this.dataDir, 'cache', `.tmp-${randomUUID()}`);
  }

  /** First run only. A seed with `file` (a local .m3u) is copied in as an uploaded list. */
  async init(seed: { name: string; url?: string; file?: string }[]): Promise<void> {
    await mkdir(path.join(this.dataDir, 'uploads'), { recursive: true });
    await mkdir(path.join(this.dataDir, 'cache'), { recursive: true });
    if (existsSync(this.file)) {
      this.lists = JSON.parse(await readFile(this.file, 'utf8')) as PlaylistConfig[];
      return;
    }
    this.lists = [];
    for (const s of seed) {
      const id = randomUUID().slice(0, 8);
      const base = { id, name: s.name, enabled: true, createdAt: new Date().toISOString() };
      if (s.file) {
        if (!existsSync(s.file)) continue;
        await copyFile(s.file, this.uploadPath(id));
        this.lists.push({ ...base, type: 'file', url: null });
      } else if (s.url) {
        this.lists.push({ ...base, type: 'url', url: s.url });
      }
    }
    await this.save();
  }

  all(): PlaylistConfig[] {
    return this.lists;
  }

  get(id: string): PlaylistConfig | undefined {
    return this.lists.find((l) => l.id === id);
  }

  async add(input: { name: string; type: 'url' | 'file'; url?: string; tempFile?: string; role?: 'links' }): Promise<PlaylistConfig> {
    const list: PlaylistConfig = {
      id: randomUUID().slice(0, 8),
      name: input.name,
      type: input.type,
      url: input.type === 'url' ? (input.url ?? null) : null,
      enabled: true,
      createdAt: new Date().toISOString(),
      ...(input.role ? { role: input.role } : {}),
    };
    if (input.type === 'file' && input.tempFile) await rename(input.tempFile, this.uploadPath(list.id));
    this.lists.push(list);
    await this.save();
    return list;
  }

  async update(id: string, patch: Partial<Pick<PlaylistConfig, 'name' | 'enabled' | 'url'>>): Promise<PlaylistConfig | undefined> {
    const list = this.get(id);
    if (!list) return undefined;
    if (typeof patch.name === 'string') list.name = patch.name;
    if (typeof patch.enabled === 'boolean') list.enabled = patch.enabled;
    if (typeof patch.url === 'string' && list.type === 'url') list.url = patch.url;
    await this.save();
    return list;
  }

  async move(id: string, dir: -1 | 1): Promise<void> {
    const i = this.lists.findIndex((l) => l.id === id);
    const j = i + dir;
    if (i < 0 || j < 0 || j >= this.lists.length) return;
    [this.lists[i], this.lists[j]] = [this.lists[j], this.lists[i]];
    await this.save();
  }

  async remove(id: string): Promise<boolean> {
    const list = this.get(id);
    if (!list) return false;
    this.lists = this.lists.filter((l) => l.id !== id);
    await rm(this.uploadPath(id), { force: true });
    await rm(this.cachePath(id), { force: true });
    await this.save();
    return true;
  }

  private async save(): Promise<void> {
    await writeFile(this.file, JSON.stringify(this.lists, null, 2), 'utf8');
  }
}
