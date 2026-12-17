import { randomBytes, scrypt, timingSafeEqual, type ScryptOptions } from 'node:crypto';

const KEY_LEN = 64;
const SCRYPT_PARAMS: ScryptOptions = { N: 16384, r: 8, p: 1 };

function deriveKey(plain: string, salt: string): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scrypt(plain, salt, KEY_LEN, SCRYPT_PARAMS, (err, derived) => (err ? reject(err) : resolve(derived)));
  });
}

/**
 * Hashes a plaintext password using Node's built-in scrypt with a 16-byte random salt.
 * Stored as `scrypt$<saltHex>$<derivedKeyHex>`.
 */
export async function hashPassword(plain: string): Promise<string> {
  const salt = randomBytes(16).toString('hex');
  const derived = await deriveKey(plain, salt);
  return `scrypt$${salt}$${derived.toString('hex')}`;
}

/**
 * Constant-time password verification. Returns false for malformed or missing hashes.
 */
export async function verifyPassword(plain: string, stored: string | null | undefined): Promise<boolean> {
  if (!stored) return false;
  const parts = stored.split('$');
  if (parts.length !== 3 || parts[0] !== 'scrypt') return false;
  const [, salt, hashHex] = parts;
  if (!salt || !hashHex) return false;
  const expected = Buffer.from(hashHex, 'hex');
  if (expected.length !== KEY_LEN) return false;
  const actual = await deriveKey(plain, salt);
  return timingSafeEqual(expected, actual);
}

/** Runs a dummy scrypt derivation when an account is not found to avoid timing enumeration. */
export async function dummyPasswordVerify(plain: string): Promise<void> {
  await deriveKey(plain, '00000000000000000000000000000000');
}
