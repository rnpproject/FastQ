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
