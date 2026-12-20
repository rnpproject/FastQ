import { checkServerReadiness } from '../server/database-policy.mjs';
import { createPlatformHandler } from '../server/platform-handler.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';
import { TOTP } from 'otpauth';
import { createAdminRouter } from '../server/platform-auth.mjs';
import {
  adminCipher,
  generateSeed,
  hashAdminPassword,
  validAdminPassword,
} from '../server/admin-credentials.mjs';

test('admin password accepts 8–256 characters without padding the minimum', () => {
  assert.equal(validAdminPassword(' 1234567 '), false);
  assert.equal(validAdminPassword('a'.repeat(8)), true);
  assert.equal(validAdminPassword('a'.repeat(256)), true);
  assert.equal(validAdminPassword('a'.repeat(257)), false);
});

const origin = 'https://admin.example.test';
const env = {
  PLATFORM_ADMIN_ENABLED: 'true',
  PLATFORM_ADMIN_ORIGIN: origin,
  PLATFORM_ADMIN_SESSION_SECRET: randomBytes(32).toString('hex'),
  PLATFORM_ADMIN_TOTP_KEY: randomBytes(32).toString('hex'),
};
const route = (pool, options = env, overrides = {}) => {
  const handler = createAdminRouter({
    pool,
    env: options,
    json: (_, status, body) => ({ status, body }),
    readJson: (req) => req.body,
    platform: (_req, _res, _url, admin) => ({ status: 200, admin }),
    ...overrides,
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
    password = randomBytes(4).toString('hex'),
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

test('owner management scopes staff, branches, credentials and sessions', async (t) => {
  const db = new PGlite();
  t.after(() => db.close());
  await db.exec(`CREATE TABLE users(id uuid primary key,name text,role text,active boolean,created_at timestamptz default now(),outlet_id uuid,password_salt text,password_hash text,login_identity text,totp_secret_ciphertext bytea);
 CREATE TABLE outlets(id uuid primary key,name text,code text,address text);
 CREATE TABLE sync_events(outlet_id uuid,received_at timestamptz default now());
 INSERT INTO outlets SELECT gen_random_uuid(),'Cabang '||i,i::text,'Alamat' FROM generate_series(1,2)i;
 INSERT INTO sync_events(outlet_id) SELECT id FROM outlets WHERE code='1';
 INSERT INTO users(id,name,role,active,outlet_id) SELECT gen_random_uuid(),role,role,true,(SELECT id FROM outlets WHERE code='1') FROM unnest(array['Pemilik','Kasir']) role;`);
  for (const migration of [
    '005_revocable_auth_sessions',
    '009_store_access',
    '014_platform_admin',
    '015_platform_auth',
    '016_owner_management',
  ])
    await db.exec(
      await readFile(new URL('../db/migrations/' + migration + '.sql', import.meta.url), 'utf8'),
    );
  await db.exec(`CREATE TABLE schema_migrations(version integer primary key);
 INSERT INTO schema_migrations VALUES(16);
 CREATE TABLE sync_devices(id integer);
 CREATE TABLE sync_event_retention(id integer);
 CREATE TABLE product_images(id integer);
 CREATE TABLE user_profile_photos(id integer);
 CREATE ROLE limited_runtime;
 GRANT SELECT ON schema_migrations TO limited_runtime;
 REVOKE CREATE ON SCHEMA public FROM PUBLIC;`);
  assert.equal((await checkServerReadiness(db)).ready, false);
  await db.exec('SET ROLE limited_runtime');
  assert.deepEqual(await checkServerReadiness(db), { ready: true, platform: true });
  await db.exec(
    'RESET ROLE;GRANT UPDATE ON schema_migrations TO limited_runtime;SET ROLE limited_runtime',
  );
  assert.equal((await checkServerReadiness(db)).ready, false);
  await db.exec('RESET ROLE');
  await db.exec(`UPDATE outlets SET owner_user_id=(SELECT id FROM users WHERE role='Pemilik');
 INSERT INTO user_outlet_access(user_id,outlet_id) SELECT u.id,o.id FROM users u,outlets o WHERE u.role='Kasir' AND o.code='2';
 INSERT INTO auth_sessions(id,user_id,expires_at) SELECT gen_random_uuid(),id,now()+interval '1 day' FROM users;`);
  const query = async (...args) => {
    const r = await db.query(...args);
    return { ...r, rowCount: r.affectedRows };
  };
  const pool = { query, connect: async () => ({ query, release() {} }) };
  const opts = {
    pool,
    json: (_, status, body) => ({ status, body }),
    isUuid: (x) => typeof x === 'string' && x.length === 36,
    readJson: (req) => req.body,
  };
  const call = route(pool, env, {
    ...opts,
    platform: createPlatformHandler(opts),
    pbkdf2: async () => 'derived',
  });
  const secret = generateSeed(),
    code = new TOTP({ secret });
  await query(
    'INSERT INTO platform_admins(username,password_hash,totp_ciphertext) VALUES($1,$2,$3)',
    [
      'owner',
      await hashAdminPassword('testadmin'),
      adminCipher(env.PLATFORM_ADMIN_TOTP_KEY).encryptTotpSecret(secret),
    ],
  );
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() });
  const login = await call('/login', {
    identifier: 'owner',
    password: 'testadmin',
    totp: code.generate({ timestamp: Date.now() - 30000 }),
  });
  const cookie = login.headers['Set-Cookie'];
  const owners = (await call('/accounts', null, cookie)).body.accounts;
  assert.equal(owners.length, 1);
  const [owner] = owners;
  assert.equal(owner.stores, 2);
  assert.equal(owner.employees, 1);
  assert.deepEqual((await call('/accounts?q=2', null, cookie)).body.accounts, owners);
  const details = (await call('/accounts?id=' + owner.id, null, cookie)).body;
  assert.deepEqual(details.roles, { Kasir: 1 });
  assert.ok(details.outlets[0].last_sync);
  assert.equal(details.outlets[1].last_sync, null);
  const summary = (await call('', null, cookie)).body;
  const overview = await call('/overview?q=2', null, cookie);
  assert.equal(overview.status, 200);
  assert.equal(overview.body.name, 'owner');
  assert.equal(overview.body.list.accounts.length, 1);
  assert.equal(overview.body.list.accounts[0].id, owner.id);
  assert.equal(overview.body.accounts, 2);
  assert.equal(overview.body.history[0].action, 'login');
  assert.equal((await call('/overview', null, 'pos_session=shop')).status, 401);
  assert.equal(summary.owners, 1);
  assert.equal(summary.usage.at(-1).registrations, 1);
  assert.equal(summary.accounts, 2);
  assert.deepEqual(
    details.outlets.map((x) => x.employees),
    [1, 1],
  );
  const staff = (await query("select id from users where role='Kasir'")).rows[0].id;
  assert.equal((await call('/accounts?id=' + staff, null, cookie)).status, 404);
  assert.equal((await call('', { action: 'revoke', id: staff }, cookie)).body.affected, 0);
  const body = {
    id: owner.id,
    newPassword: 'changed-01',
    confirmPassword: 'changed-01',
    totp: code.generate(),
  };
  const reset = (extra) => call('/owner-password', { ...body, ...extra }, cookie);
  assert.equal((await reset({ totp: '' })).status, 400);
  assert.equal((await reset({ confirmPassword: 'x' })).status, 400);
  assert.equal((await reset({ id: staff })).status, 404);
  assert.equal((await reset({})).status, 200);
  assert.equal((await reset({})).status, 400);
  assert.deepEqual(
    (
      await query(
        'select role,password_hash,revoked_at is not null as revoked from users join auth_sessions on users.id=user_id order by role',
      )
    ).rows,
    [
      { role: 'Kasir', password_hash: null, revoked: false },
      { role: 'Pemilik', password_hash: 'derived', revoked: true },
    ],
  );
  assert.deepEqual((await query('select action,affected from platform_actions')).rows, [
    { action: 'reset_owner_password', affected: 1 },
  ]);

  assert.equal((await call('/logout', {}, cookie)).status, 200);
  const revoked = await call('/overview', null, cookie);
  assert.equal(revoked.status, 401);
  assert.equal(revoked.body.list, undefined);
});
