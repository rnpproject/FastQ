import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';
import { TOTP } from 'otpauth';
import { createAdminRouter } from '../server/platform-auth.mjs';
import { adminCipher, generateSeed, hashAdminPassword } from '../server/admin-credentials.mjs';

const origin = 'https://admin.example.test';
const env = {
  PLATFORM_ADMIN_ENABLED: 'true',
  PLATFORM_ADMIN_ORIGIN: origin,
  PLATFORM_ADMIN_SESSION_SECRET: randomBytes(32).toString('hex'),
  PLATFORM_ADMIN_TOTP_KEY: randomBytes(32).toString('hex'),
};
const route = (pool, options = env) => {
  const handler = createAdminRouter({
    pool,
    env: options,
    json: (_, status, body) => ({ status, body }),
    readJson: (req) => req.body,
    platform: (_req, _res, _url, admin) => ({ status: 200, admin }),
  });
  return async (path = '', body, cookie = '', source = origin) => {
    const headers = {};
    const result = await handler(
      {
        method: body ? 'POST' : 'GET',
        body,
        headers: { origin: source, cookie },
        socket: { remoteAddress: '127.0.0.1' },
      },
      { setHeader: (k, v) => (headers[k] = v) },
      new URL(origin + '/api/platform' + path),
    );
    return { ...result, headers };
  };
};
test('platform is closed without dedicated keys or when origin or IP is not allowed', async () => {
  const noDB = { query: () => assert.fail('No SQL before access checks') };
  for (const cfg of [
    { PLATFORM_ADMIN_ENABLED: 'false' },
    { PLATFORM_ADMIN_SESSION_SECRET: env.PLATFORM_ADMIN_TOTP_KEY },
    { PLATFORM_ADMIN_TOTP_KEY: '' },
    { PLATFORM_ADMIN_SESSION_TIMEOUT: '901' },
  ]) {
    assert.equal((await route(noDB, { ...env, ...cfg })()).status, 503);
  }
  assert.equal((await route(noDB)('/login', {}, '', 'https://other.example.test')).status, 403);
  assert.equal(
    (await route(noDB, { ...env, PLATFORM_ADMIN_ALLOWED_IPS: '127.0.0.2' })()).status,
    403,
  );
});
test('only admin credentials plus fresh TOTP create a revocable, expiring admin session', async (t) => {
  const db = new PGlite();
  t.after(() => db.close());
  await db.exec(
    await readFile(new URL('../db/migrations/015_platform_auth.sql', import.meta.url), 'utf8'),
  );
  async function query(...args) {
    const r = await db.query(...args);
    return { ...r, rowCount: r.affectedRows };
  }
  const call = route({ query, connect: async () => ({ query, release() {} }) });
  const secret = generateSeed(),
    password = randomBytes(20).toString('hex'),
    cipher = adminCipher(env.PLATFORM_ADMIN_TOTP_KEY);
  const hash = await hashAdminPassword(password);
  assert.match(hash, /^\$argon2id\$/);
  await query(
    'INSERT INTO platform_admins(username,password_hash,totp_ciphertext) VALUES($1,$2,$3)',
    ['owner', hash, cipher.encryptTotpSecret(secret)],
  );
  const code = new TOTP({ secret });
  const login = { identifier: 'owner', password };
  assert.equal((await call('', null, 'pos_session=shop')).status, 401);
  assert.equal((await call('/login', login)).status, 401);
  assert.equal(
    (await call('/login', { ...login, password: 'invalid', totp: code.generate() })).status,
    401,
  );
  const timestamp = Date.now();
  t.mock.timers.enable({ apis: ['Date'], now: timestamp });
  const first = { ...login, totp: code.generate({ timestamp: timestamp - 30000 }) };
  const result = await call('/login', first);
  assert.equal(result.status, 200);
  const cookie = result.headers['Set-Cookie'];
  assert.match(
    cookie,
    /^__Host-fastq_admin=.+HttpOnly; Path=\/; SameSite=Strict; Max-Age=28800; Secure/,
  );
  assert.equal((await call('', null, cookie)).admin.name, 'owner');
  assert.equal((await call('/login', first)).status, 401);
  await query("UPDATE platform_admin_sessions SET last_seen=now()-interval '16 minutes'");
  assert.equal((await call('', null, cookie)).status, 401);
  const next = await call('/login', { ...login, totp: code.generate() });
  assert.equal(next.status, 200);
  const current = next.headers['Set-Cookie'];
  assert.equal((await call('/logout', {}, current)).status, 200);
  assert.equal((await call('', null, current)).status, 401);
  for (let i = 0; i < 5; i++)
    assert.equal((await call('/login', { identifier: 'owner' })).status, 401);
  assert.equal((await call('/login', login)).status, 429);
  assert.equal(
    (await query("SELECT * FROM platform_admin_events WHERE event='login'")).rows.length,
    2,
  );
});
