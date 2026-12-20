import test from 'node:test';
import assert from 'node:assert/strict';
import { createPlatformHandler, checkRegistration } from '../server/platform-handler.mjs';
const owner = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const user = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
function setup({ installed = true } = {}) {
  const queries = [];

  const handler = createPlatformHandler({
    isUuid: (value) => typeof value === 'string' && /^[a-f0-9-]{36}$/i.test(value),
    json: (_, status, body) => ({ status, body }),
    readJson: async (req) => req.body,
    pool: {
      async query(sql, values) {
        queries.push({ sql, values });
        if (sql.includes('to_regclass')) return { rows: [{ installed }] };
        if (sql.includes('FROM users u LEFT JOIN')) return { rows: [{ id: owner }, { id: user }] };
        return { rows: [{ affected: 1 }], rowCount: 1 };
      },
    },
  });
  return {
    queries,
    call: (body, path = '/api/platform') =>
      handler({ method: body ? 'POST' : 'GET', body }, null, new URL(path, 'https://app.test'), {
        id: owner,
      }),
  };
}
test('platform rejects invalid changes', async () => {
  const { call, queries } = setup();
  assert.equal((await call({ action: 'registration', open: 'false' })).status, 400);
  assert.equal((await call({ action: 'revoke', id: 'invalid' })).status, 400);
  assert.ok(queries.every((row) => !row.sql.includes('UPDATE')));
});
test('platform mutations and audit records use the same database statement', async () => {
  const { call, queries } = setup();
  for (const action of [
    { action: 'registration', open: false },
    { action: 'revoke', id: user },
  ]) {
    assert.equal((await call(action)).status, 200);
    assert.match(queries.at(-1).sql, /UPDATE[\s\S]+INSERT INTO platform_actions/);
    assert.equal(queries.at(-1).values[1], owner);
  }
});
test('platform account search uses bound parameters for POS accounts only', async () => {
  const { call, queries } = setup();
  const result = await call(null, '/api/platform/accounts?q=Kedai&page=2');
  assert.deepEqual(queries.at(-1).values, ['Kedai', 10]);
  assert.deepEqual(
    result.body.accounts.map((a) => a.id),
    [owner, user],
  );
});
test('registration follows the platform setting and remains compatible before migration', async () => {
  const client = (installed, open) => ({
    query: async (sql) => ({
      rows: [sql.includes('to_regclass') ? { installed } : { registration_open: open }],
    }),
  });
  await checkRegistration(client(false, false));
  await checkRegistration(client(true, true));
  await assert.rejects(checkRegistration(client(true, false)), { status: 403 });
  assert.equal((await setup({ installed: false }).call()).status, 503);
});

test('daily totals reuse overlapping days and concurrent reads without caching admin data', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-12-20T17:01:00Z') });
  const batches = [];
  const handler = createPlatformHandler({
    json: (_, status, body) => ({ status, body }),
    pool: {
      async query(sql, params) {
        if (sql.includes('to_regclass')) return { rows: [{ installed: true }] };
        if (sql.includes('unnest($1::date[])')) {
          batches.push(params[0].length);
          return { rows: params[0].map((day) => ({ day, events: 1 })) };
        }
        return { rows: [{}] };
      },
    },
  });
  const get = (path, actor = { id: owner, name: 'owner' }) =>
    handler({ method: 'GET' }, null, new URL('/api/platform' + path, 'https://app.test'), actor);
  const overview = await get('?view=summary');
  assert.equal(overview.body.usage, undefined);
  assert.deepEqual(batches, []);
  const [week, month] = await Promise.all([get('/activity?days=7'), get('/activity?days=30')]);
  assert.equal(week.body.usage.at(-1).day, '2026-12-21');
  assert.deepEqual(month.body.usage.slice(-7), week.body.usage);
  await get('/activity');
  assert.deepEqual(batches, [7, 23]);
  assert.equal((await get('/activity', null)).status, 401);
  await get('/activity?fresh=1');
  t.mock.timers.tick(21000);
  await get('/activity');
  t.mock.timers.tick(300000);
  await get('/activity');
  assert.deepEqual(batches, [7, 23, 1, 1, 7]);
});
