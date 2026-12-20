import { createInterface } from 'node:readline/promises';
import { Writable } from 'node:stream';
import { Pool } from 'pg';
import {
  adminCipher,
  generateSeed,
  hashAdminPassword,
  totpStep,
  validAdminName,
  validAdminPassword,
} from '../server/admin-credentials.mjs';
import { postgresSslFromEnv } from '../server/postgres-config.mjs';
import { existsSync } from 'node:fs';
if (existsSync('.env')) process.loadEnvFile('.env');
async function manage() {
  const action = process.argv[2];
  if (!['create', 'reset', 'disable'].includes(action))
    throw Error('Pilih create, reset, atau disable.');
  if (!process.stdin.isTTY || !process.stdout.isTTY) throw Error('Gunakan terminal interaktif.');
  const connectionString = process.env.POS_MIGRATION_DATABASE_URL;
  if (!connectionString) throw Error('POS_MIGRATION_DATABASE_URL belum diatur.');
  const pool = new Pool({
    connectionString,
    ssl: postgresSslFromEnv(),
    max: 1,
    connectionTimeoutMillis: 15000,
  });
  let muted = false;
  const output = new Writable({
    write(chunk, encoding, done) {
      if (!muted) process.stdout.write(chunk);
      done();
    },
  });
  const rl = createInterface({ input: process.stdin, output, terminal: true, historySize: 0 });
  async function hidden(prompt) {
    process.stdout.write(prompt);
    muted = true;
    try {
      return await rl.question('');
    } finally {
      muted = false;
      process.stdout.write('\n');
    }
  }
  let client;
  try {
    const username = (await rl.question('Username Super Admin: ')).trim().toLowerCase();
    if (!validAdminName(username))
      throw Error(
        'Gunakan 3-64 karakter a-z, angka, titik, garis bawah atau tanda hubung. Awali dengan huruf atau angka.',
      );
    const exists = await pool.query('SELECT id FROM platform_admins WHERE username=$1', [username]);
    if (action === 'create' && exists.rowCount) throw Error('Username sudah terdaftar.');
    if (action !== 'create' && !exists.rowCount) throw Error('Akun tidak ditemukan.');
    if (
      action !== 'create' &&
      (await rl.question('Ketik ' + username + ' untuk konfirmasi ' + action + ': ')) !== username
    )
      throw Error('Dibatalkan.');
    let credentials;
    if (action !== 'disable') {
      const cipher = adminCipher(process.env.PLATFORM_ADMIN_TOTP_KEY);
      const password = await hidden('Kata sandi baru (8–256 karakter, input disembunyikan): ');
      if (!validAdminPassword(password))
        throw Error(
          'Gunakan 8–256 karakter. Spasi di awal dan akhir tidak dihitung untuk batas minimum.',
        );
      if (password !== (await hidden('Ulangi kata sandi: '))) throw Error('Kata sandi tidak sama.');
      const seed = generateSeed();
      console.log(
        'Tambahkan akun FastQ ' +
          username +
          ' di autentikator. Gunakan TOTP SHA1, 6 digit, 30 detik.\nKunci rahasia sekali tampil: ' +
          seed,
      );
      const step = totpStep(seed, await hidden('Kode autentikator: '));
      if (step === null) throw Error('Kode tidak valid. Akun belum diubah.');
      credentials = [
        username,
        await hashAdminPassword(password),
        cipher.encryptTotpSecret(seed),
        step,
      ];
    }
    client = await pool.connect();
    await client.query('BEGIN');
    const result =
      action === 'create'
        ? await client.query(
            'INSERT INTO platform_admins(username,password_hash,totp_ciphertext,last_totp_step) VALUES($1,$2,$3,$4) RETURNING id',
            credentials,
          )
        : action === 'reset'
          ? await client.query(
              'UPDATE platform_admins SET password_hash=$2,totp_ciphertext=$3,last_totp_step=$4,active=true WHERE username=$1 RETURNING id',
              credentials,
            )
          : await client.query(
              'UPDATE platform_admins SET active=false WHERE username=$1 RETURNING id',
              [username],
            );
    const id = result.rows[0].id;
    await client.query('DELETE FROM platform_admin_sessions WHERE admin_id=$1', [id]);
    await client.query('DELETE FROM platform_passkeys WHERE admin_id=$1', [id]);
    await client.query('DELETE FROM platform_challenges WHERE admin_id=$1', [id]);
    await client.query('INSERT INTO platform_admin_events(admin_id,event) VALUES($1,$2)', [
      id,
      action,
    ]);
    await client.query('COMMIT');
    console.log(
      action === 'disable'
        ? 'Akun dinonaktifkan.'
        : 'Akun siap. Gunakan kode TOTP berikutnya di /admin/login.',
    );
  } catch (error) {
    if (client) await client.query('ROLLBACK');
    throw error;
  } finally {
    client?.release();
    rl.close();
    await pool.end();
  }
}
manage().catch((error) => {
  console.error(
    error.code
      ? 'Operasi admin gagal (' + error.code + '). Periksa migrasi dan koneksi.'
      : error.message,
  );
  process.exitCode = 1;
});
