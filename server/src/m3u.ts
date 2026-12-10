import { createReadStream } from 'node:fs';
import { createInterface } from 'node:readline';
import { M3UParser, type M3UEntry } from './m3u-core.js';

export * from './m3u-core.js';

/** Streams a playlist file; returns how many entries were found. */
export async function parseM3UFile(file: string, onEntry: (entry: M3UEntry) => void): Promise<number> {
  let count = 0;
  const parser = new M3UParser((e) => {
    count++;
    onEntry(e);
  });
  const rl = createInterface({ input: createReadStream(file, { encoding: 'utf8' }), crlfDelay: Infinity });
  for await (const line of rl) parser.push(line);
  return count;
}

