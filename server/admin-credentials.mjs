import { randomBytes } from 'node:crypto';
import { hash, argon2id } from 'argon2';
import { Secret, TOTP } from 'otpauth';
import { createAuthSecurity } from './auth-security.mjs';

export const validAdminPassword = (password) =>
  typeof password === 'string' && password.trim().length >= 8 && password.length <= 256;
export const validAdminName = (name) =>
  typeof name === 'string' && /^[a-z0-9][a-z0-9_.-]{2,63}$/.test(name);
export const validKey = (key) => typeof key === 'string' && /^[a-f0-9]{64}$/i.test(key);
export function generateSeed() {
  return Secret.fromHex(randomBytes(20).toString('hex')).base32;
}
export function totpStep(secret, token) {
  if (!secret || typeof token !== 'string' || !/^\d{6}$/.test(token)) return null;
  const timestamp = Date.now();
  const delta = new TOTP({ secret }).validate({ token, timestamp, window: 1 });
  return delta === null ? null : Math.floor(timestamp / 30000) + delta;
}
export function adminCipher(key) {
  if (!validKey(key)) throw Error('PLATFORM_ADMIN_TOTP_KEY harus berisi 64 karakter heksadesimal.');
  return createAuthSecurity({ totpEncryptionKey: key });
}
export function hashAdminPassword(password) {
  return hash(password, { type: argon2id, memoryCost: 65536, timeCost: 3, parallelism: 1 });
}
