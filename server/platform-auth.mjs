import { adminSessionQuery, loadAdminOverview } from './platform-handler.mjs';
import { randomBytes, createHmac } from 'node:crypto';
import { isIP } from 'node:net';
import { verify } from 'argon2';
import {
  generateRegistrationOptions,
  generateAuthenticationOptions,
  verifyRegistrationResponse,
  verifyAuthenticationResponse,
} from '@simplewebauthn/server';
import {
  adminCipher,
  hashAdminPassword,
  totpStep,
  validAdminName,
  validKey,
} from './admin-credentials.mjs';

const ipAddress = (value) => String(value || '').replace(/^::ffff:/, '');
const list = (value) =>
  String(value || '')
    .split(',')
    .map(ipAddress)
    .map((x) => x.trim())
    .filter(Boolean);
const denied = 'Nama pengguna, kredensial, atau kode autentikasi tidak valid.';
const idleMax = 900;
const absoluteMax = 8 * 3600;

export function createAdminRouter({
  pool,
  readJson,
  json,
  platform,
  pbkdf2,
  isUuid,
  isPlatformReady,
  env = process.env,
}) {
  const enabled = env.PLATFORM_ADMIN_ENABLED === 'true';
  const key = env.PLATFORM_ADMIN_SESSION_SECRET;
  const encryption = env.PLATFORM_ADMIN_TOTP_KEY;
  const idle = Number(env.PLATFORM_ADMIN_SESSION_TIMEOUT || idleMax);
  const allowed = list(env.PLATFORM_ADMIN_ALLOWED_IPS);
  const proxy = ipAddress(env.PLATFORM_ADMIN_TRUSTED_PROXY);
  let origin;
  try {
    origin = new URL(env.PLATFORM_ADMIN_ORIGIN);
  } catch {}
  const local =
    env.NODE_ENV === 'development' &&
    origin?.protocol === 'http:' &&
    ['localhost', '127.0.0.1', '[::1]'].includes(origin.hostname);
  const configured =
    origin &&
    (local || origin.protocol === 'https:') &&
    validKey(key) &&
    validKey(encryption) &&
    key.toLowerCase() !== encryption.toLowerCase() &&
    ![env.POS_SESSION_SECRET, env.POS_TOTP_ENCRYPTION_KEY].includes(key) &&
    ![env.POS_SESSION_SECRET, env.POS_TOTP_ENCRYPTION_KEY].includes(encryption) &&
    Number.isInteger(idle) &&
    idle >= 60 &&
    idle <= idleMax &&
    allowed.every((ip) => isIP(ip)) &&
    (!proxy || isIP(proxy));
  const cookieName = local ? 'fastq_admin_dev' : '__Host-fastq_admin';
  const digest = (value) => createHmac('sha256', key).update(value).digest('hex');
  function cookie(res, token = '') {
    res.setHeader(
      'Set-Cookie',
      cookieName +
        '=' +
        token +
        '; HttpOnly; Path=/; SameSite=Strict; Max-Age=' +
        (token ? absoluteMax : 0) +
        (local ? '' : '; Secure'),
    );
  }
  let dummy;
  async function limit(bucket, max) {
    const { rows } = await pool.query(
      `INSERT INTO platform_admin_attempts(bucket,attempts,expires_at)
VALUES($1,1,now()+interval '15 minutes')
ON CONFLICT(bucket) DO UPDATE SET
attempts=CASE WHEN platform_admin_attempts.expires_at<=now() THEN 1 ELSE platform_admin_attempts.attempts+1 END,
expires_at=CASE WHEN platform_admin_attempts.expires_at<=now() THEN EXCLUDED.expires_at ELSE platform_admin_attempts.expires_at END
RETURNING attempts`,
      [digest(bucket)],
    );
    return rows[0].attempts > max;
  }
  async function log(id, event) {
    await pool.query('INSERT INTO platform_admin_events(admin_id,event) VALUES($1,$2)', [
      id,
      event,
    ]);
  }
  async function challenge(admin) {
    const options = admin
      ? await generateRegistrationOptions({
          rpName: 'FastQ Admin',
          rpID: origin.hostname,
          userName: admin.name,
          userID: Buffer.from(admin.id),
          attestationType: 'none',
          authenticatorSelection: { residentKey: 'required', userVerification: 'required' },
        })
      : await generateAuthenticationOptions({
          rpID: origin.hostname,
          userVerification: 'required',
        });
    await pool.query('DELETE FROM platform_challenges WHERE expires_at<=now()');
    await pool.query('INSERT INTO platform_challenges(challenge,admin_id) VALUES($1,$2)', [
      options.challenge,
      admin?.id || null,
    ]);
    return options;
  }
  async function verifyKey(input, user, enrolling) {
    if (!user || typeof input.challenge !== 'string' || typeof input.response?.id !== 'string')
      return null;
    const consumed = await pool.query(
      'DELETE FROM platform_challenges WHERE challenge=$1 AND admin_id IS NOT DISTINCT FROM $2::uuid AND expires_at>now() RETURNING challenge',
      [input.challenge, enrolling ? user.id : null],
    );
    if (!consumed.rowCount) return null;
    const opts = {
      response: input.response,
      expectedChallenge: input.challenge,
      expectedOrigin: origin.origin,
      expectedRPID: origin.hostname,
      requireUserVerification: true,
    };
    if (enrolling) {
      const check = await verifyRegistrationResponse(opts).catch(() => null);
      return check?.verified ? check.registrationInfo.credential : null;
    }
    const {
      rows: [item],
    } = await pool.query('SELECT * FROM platform_passkeys WHERE admin_id=$1 AND credential_id=$2', [
      user.id,
      input.response.id,
    ]);
    if (!item) return null;
    const check = await verifyAuthenticationResponse({
      ...opts,
      credential: {
        id: item.credential_id,
        publicKey: new Uint8Array(item.public_key),
        counter: Number(item.counter),
      },
    }).catch(() => null);
    if (!check?.verified) return null;
    return { id: item.credential_id, counter: check.authenticationInfo.newCounter };
  }
  let schemaCheckedUntil = 0;
  return async function adminRouter(req, res, url) {
    if (!enabled || !configured || !pool)
      return json(res, 503, {
        error: 'Panel admin belum diaktifkan atau konfigurasi server tidak lengkap.',
      });
    const address = ipAddress(req.socket.remoteAddress);
    const ip = proxy && address === proxy ? ipAddress(req.headers['x-real-ip']) : address;
    const post = req.method === 'POST';
    if (
      !isIP(ip) ||
      (allowed.length && !allowed.includes(ip)) ||
      ((post || req.headers.origin) && req.headers.origin !== origin.origin) ||
      (req.headers['sec-fetch-site'] && req.headers['sec-fetch-site'] !== 'same-origin')
    )
      return json(res, 403, { error: 'Akses admin ditolak.' });
    const route = url.pathname.slice('/api/platform'.length);
    if (isPlatformReady && !isPlatformReady())
      return json(res, 503, { error: 'Migrasi database 014 dan 015 diperlukan.' });
    if (!isPlatformReady && Date.now() >= schemaCheckedUntil) {
      const {
        rows: [schema],
      } = await pool.query("SELECT to_regclass('public.platform_admins') IS NOT NULL AS ready");
      if (!schema.ready) return json(res, 503, { error: 'Migrasi database 015 diperlukan.' });
      schemaCheckedUntil = Date.now() + 60000;
    }
    const cipher = adminCipher(encryption);
    const token = cipher.readCookie(req, cookieName);
    const sid = token && /^[A-Za-z0-9_-]{43}$/.test(token) ? digest(token) : null;
    if (post && route === '/logout') {
      if (sid)
        await pool.query(
          `WITH ended AS (DELETE FROM platform_admin_sessions WHERE digest=$1 RETURNING admin_id)
INSERT INTO platform_admin_events(admin_id,event) SELECT admin_id,'logout' FROM ended`,
          [sid],
        );
      cookie(res);
      return json(res, 200, { ok: true });
    }
    const signingIn = post && route === '/login';
    const enrolling = post && route === '/passkeys';
    const resetting = post && route === '/owner-password';
    const throttled = () =>
      json(res, 429, { error: 'Terlalu banyak percobaan. Tunggu hingga 15 menit.' });
    if (post && (route === '/challenge' || signingIn || enrolling || resetting)) {
      if (await limit('ip:' + ip, 30)) return throttled();
      if (route === '/challenge') return json(res, 200, await challenge(null));
    }
    let admin;
    if (!signingIn) {
      if (sid) {
        const start = performance.now();
        const overview = req.method === 'GET' && route === '/overview';
        admin = overview
          ? await loadAdminOverview(pool, url, sid, idle)
          : (await pool.query(adminSessionQuery, [sid, idle])).rows[0];
        res.appendHeader?.(
          'Server-Timing',
          (overview ? 'overview' : 'session') + ';dur=' + (performance.now() - start).toFixed(1),
        );
        if (admin && overview) {
          res.setHeader('X-Admin-Idle', String(idle));
          return json(res, 200, admin);
        }
      }
      if (!admin) return json(res, 401, { error: 'Masuk kembali ke panel admin.' });
      res.setHeader('X-Admin-Idle', String(idle));
      if (post && route === '/passkeys/options') return json(res, 200, await challenge(admin));
      if (!enrolling && !resetting) return platform(req, res, url, admin);
    }
    const input = await readJson(req, 32768);
    const name =
      admin?.name ||
      (typeof input.identifier === 'string' ? input.identifier.trim().toLowerCase() : '');
    if (!validAdminName(name)) return json(res, 401, { error: denied });
    const bucket = 'account:' + name;
    if (await limit(bucket, 5)) return throttled();
    const {
      rows: [user],
    } = await pool.query('SELECT * FROM platform_admins WHERE username=$1 AND active', [name]);
    const fail = async () => {
      await log(user?.id || null, 'login_failed');
      return json(res, admin ? 400 : 401, {
        error: resetting ? 'Gunakan kode autentikator admin baru yang belum dipakai.' : denied,
      });
    };
    let passkey;
    if (resetting) {
      if (!user || user.id !== admin.id) return fail();
      if (
        !isUuid(input?.id) ||
        typeof input.newPassword !== 'string' ||
        input.newPassword.length < 10 ||
        input.newPassword.length > 256 ||
        input.newPassword !== input.confirmPassword
      )
        return json(res, 400, {
          error: 'Konfirmasi kata sandi harus sama dan berisi 10–256 karakter.',
        });
    } else if (enrolling || input.response) {
      passkey = await verifyKey(input, user, enrolling);
      if (!passkey) return fail();
    } else {
      if (typeof input.password !== 'string' || input.password.length > 256) return fail();
      if (!user) dummy ??= hashAdminPassword(randomBytes(32).toString('hex'));
      const ok = await verify(user?.password_hash ?? (await dummy), input.password);
      if (!ok || !user) return fail();
    }
    const step = totpStep(cipher.decryptTotpSecret(user.totp_ciphertext), input.totp);
    if (step === null) return fail();
    const fresh = randomBytes(32).toString('base64url');
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const consumed = await client.query(
        `UPDATE platform_admins SET last_totp_step=$2 WHERE id=$1 AND active AND last_totp_step<$2 AND password_hash=$3 AND totp_ciphertext=$4`,
        [user.id, step, user.password_hash, user.totp_ciphertext],
      );
      if (!consumed.rowCount) {
        await client.query('ROLLBACK');
        return fail();
      }
      if (resetting) {
        const salt = randomBytes(16).toString('hex');
        const hash = await pbkdf2(input.newPassword, salt);
        const updated = await client.query(
          "UPDATE users SET password_salt=$2,password_hash=$3 WHERE id=$1 AND active AND role='Pemilik' RETURNING id",
          [input.id, salt, hash],
        );
        if (!updated.rows.length) {
          await client.query('ROLLBACK');
          return json(res, 404, { error: 'Pemilik aktif tidak ditemukan.' });
        }
        await client.query(
          `WITH revoked AS (
          UPDATE auth_sessions SET revoked_at=now() WHERE user_id=$1 AND revoked_at IS NULL AND expires_at>now() RETURNING id)
          INSERT INTO platform_actions(actor_id,action,target_id,affected)
          SELECT $2,'reset_owner_password',$1,count(*)::int FROM revoked`,
          [input.id, user.id],
        );
      } else if (enrolling) {
        await client.query(
          'INSERT INTO platform_passkeys(admin_id,credential_id,public_key,counter) VALUES($1,$2,$3,$4)',
          [user.id, passkey.id, Buffer.from(passkey.publicKey), passkey.counter],
        );
      } else {
        if (passkey)
          await client.query(
            'UPDATE platform_passkeys SET counter=$3 WHERE admin_id=$1 AND credential_id=$2',
            [user.id, passkey.id, passkey.counter],
          );
        await client.query(
          "DELETE FROM platform_admin_sessions WHERE created_at<=now()-interval '8 hours' OR digest=$1",
          [sid],
        );
        await client.query('INSERT INTO platform_admin_sessions(admin_id,digest) VALUES($1,$2)', [
          user.id,
          digest(fresh),
        ]);
      }
      if (!resetting)
        await client.query('INSERT INTO platform_admin_events(admin_id,event) VALUES($1,$2)', [
          user.id,
          enrolling ? 'passkey_added' : passkey ? 'login_passkey' : 'login',
        ]);
      await client.query(
        'DELETE FROM platform_admin_attempts WHERE bucket=$1 OR expires_at<=now()',
        [digest(bucket)],
      );
      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
    if (signingIn) cookie(res, fresh);
    return json(res, 200, { ok: true });
  };
}
