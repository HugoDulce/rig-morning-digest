import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';

function appWith(files: Record<string, string>) {
  const dir = mkdtempSync(join(tmpdir(), 'rig-'));
  for (const [n, t] of Object.entries(files)) writeFileSync(join(dir, `${n}.jsonl`), t);
  return createApp({ adapter: 'x', installed: 'x', beatEverySeconds: 1, runsDir: dir });
}

describe('GET /digest/:night', () => {
  it('renders rows, dashes, warn marks and bad lines', async () => {
    const lines = [
      '{"at":"2026-10-28T01:00:00+02:00","job":"b","status":"retry","owner":null}',
      '{"at":"2026-10-28T01:05:00+02:00","job":"b","status":"fail","owner":null,"error":"boom"}',
      '{"at":"2026-10-28T01:00:00+02:00","job":"a","status":"ok","owner":"ana"}',
      'not json',
    ].join('\n');
    const res = await appWith({ '2026-10-28': lines }).request('/digest/2026-10-28');
    const html = await res.text();
    expect(res.status).toBe(200);
    expect(html).toContain('2026-10-28T01:05:00+02:00');
    expect(html).toContain('<td class="warn">fail</td>');
    expect(html).toContain('<td>—</td>');
    expect(html).toContain('1 line did not parse');
    expect(html.indexOf('<td>a</td>')).toBeLessThan(html.indexOf('<td>b</td>'));
  });
  it('marks retries >= 3', async () => {
    const l = '{"at":"t","job":"a","status":"retry","owner":"x"}\n';
    const html = await (await appWith({ '2026-10-28': l.repeat(3) }).request('/digest/2026-10-28')).text();
    expect(html).toContain('<td class="warn">3</td>');
  });
  it('says nothing ran for an empty file', async () => {
    const html = await (await appWith({ '2026-10-28': '' }).request('/digest/2026-10-28')).text();
    expect(html).toContain('nothing ran');
  });
  it('404s for a missing night', async () => {
    expect((await appWith({}).request('/digest/2026-10-28')).status).toBe(404);
  });
});
