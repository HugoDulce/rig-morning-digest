import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import type { DigestRow } from '../src/digest/types.js';

const NORMAL = '2026-01-10';
const EMPTY = '2026-01-11';
const BAD = '2026-01-12';
const MISSING = '2026-01-13';

type Line = { at: string; job: string; status: string; owner: string | null; error?: string };
const line = (job: string, status: string, owner: string | null, minute: number, error?: string): string => {
  const l: Line = { at: `2026-01-10T02:${String(minute).padStart(2, '0')}:00+01:00`, job, status, owner };
  if (error) l.error = error;
  return JSON.stringify(l);
};

let dir: string;
let app: ReturnType<typeof createApp>;

beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), 'rig-digest-'));
  // File order is deliberately not sorted, so the tests prove the sort.
  const normal = [
    line('zulu-cleanup', 'ok', 'zoe', 1),
    line('bravo-backup', 'retry', 'ben', 2, 'timeout'),
    line('bravo-backup', 'retry', 'ben', 3, 'timeout'),
    line('bravo-backup', 'retry', 'ben', 4, 'timeout'),
    line('bravo-backup', 'ok', 'ben', 5),
    line('mike-report', 'fail', null, 6, 'boom'),
    line('alpha-sync', 'ok', 'ana', 7),
  ];
  writeFileSync(join(dir, `${NORMAL}.jsonl`), normal.join('\n') + '\n');
  writeFileSync(join(dir, `${EMPTY}.jsonl`), '');
  writeFileSync(join(dir, `${BAD}.jsonl`), [line('good-job', 'ok', 'gus', 1), 'this is not json'].join('\n') + '\n');
  app = createApp({ adapter: 'shim', installed: '2026-10-29T14:06:00+01:00', beatEverySeconds: 60, runsDir: dir });
});

afterAll(() => rmSync(dir, { recursive: true, force: true }));

const SORTED = ['alpha-sync', 'bravo-backup', 'mike-report', 'zulu-cleanup'];

type Body = { night: string; rows: DigestRow[]; badLines: number };
const json = async (night: string): Promise<Body> => (await app.request(`/api/digest/${night}`)).json();

describe('normal night', () => {
  it('page: 200, every job name, and a dash for the null owner', async () => {
    const res = await app.request(`/digest/${NORMAL}`);
    const html = await res.text();
    expect(res.status).toBe(200);
    for (const job of SORTED) expect(html).toContain(job);
    expect(html).toContain('—');
  });

  it('json: 200 with rows sorted by job', async () => {
    const res = await app.request(`/api/digest/${NORMAL}`);
    expect(res.status).toBe(200);
    const body = (await res.json()) as Body;
    expect(body.night).toBe(NORMAL);
    expect(body.badLines).toBe(0);
    expect(body.rows.map((r) => r.job)).toEqual(SORTED);
    expect(body.rows.find((r) => r.job === 'mike-report')?.owner).toBeNull();
  });

  it('page and json list the jobs in the same order', async () => {
    const html = await (await app.request(`/digest/${NORMAL}`)).text();
    const body = await json(NORMAL);
    const positions = body.rows.map((r) => html.indexOf(r.job));
    expect(positions.every((p) => p >= 0)).toBe(true);
    expect(positions).toEqual([...positions].sort((a, b) => a - b));
  });
});

describe('night with no file', () => {
  it('page answers 404', async () => {
    expect((await app.request(`/digest/${MISSING}`)).status).toBe(404);
  });

  it('json answers 404', async () => {
    expect((await app.request(`/api/digest/${MISSING}`)).status).toBe(404);
  });
});

describe('empty night', () => {
  it('page says nothing ran', async () => {
    const res = await app.request(`/digest/${EMPTY}`);
    expect(res.status).toBe(200);
    expect(await res.text()).toContain('nothing ran');
  });

  it('json has no rows', async () => {
    const res = await app.request(`/api/digest/${EMPTY}`);
    expect(res.status).toBe(200);
    expect((await res.json()) as Body).toMatchObject({ rows: [], badLines: 0 });
  });
});

describe('night with one bad line', () => {
  it('json counts the bad line and keeps the good row', async () => {
    const res = await app.request(`/api/digest/${BAD}`);
    expect(res.status).toBe(200);
    const body = (await res.json()) as Body;
    expect(body.badLines).toBe(1);
    expect(body.rows.map((r) => r.job)).toEqual(['good-job']);
  });

  it('page answers 200 and still renders the good row', async () => {
    const res = await app.request(`/digest/${BAD}`);
    expect(res.status).toBe(200);
    expect(await res.text()).toContain('good-job');
  });
});
