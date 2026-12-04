import { Inject, Injectable } from '@nestjs/common';
import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { APP_CONFIG, AppConfig } from '../config/config';

/**
 * Field-level encryption for MFA secrets, NIN and group invite URLs (TRD 13).
 * AES-256-GCM with a key from Secrets Manager. Ciphertext carries a version and
 * key ID so keys can rotate: v1.<keyId>.<iv>.<tag>.<ciphertext> (base64url).
 * A KMS envelope adapter can replace the key source without changing callers.
 */
@Injectable()
export class FieldCipher {
  private readonly keyId: string;
  private readonly keys: Map<string, Buffer>;

  constructor(@Inject(APP_CONFIG) config: AppConfig) {
    this.keys = new Map();
    for (const entry of config.FIELD_ENCRYPTION_KEYS.split(',')) {
      const [id, b64] = entry.split(':');
      const key = Buffer.from(b64 ?? '', 'base64');
      if (!id || key.length !== 32) throw new Error('FIELD_ENCRYPTION_KEYS must be id:base64(32 bytes)[,id:base64...]');
      this.keys.set(id, key);
    }
    this.keyId = config.FIELD_ENCRYPTION_KEYS.split(',')[0]!.split(':')[0]!; // first key encrypts
  }

  encrypt(plaintext: string): string {
    const iv = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', this.keys.get(this.keyId)!, iv);
    const ct = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
    return ['v1', this.keyId, iv.toString('base64url'), cipher.getAuthTag().toString('base64url'), ct.toString('base64url')].join('.');
  }

  decrypt(value: string): string {
    const [version, keyId, iv, tag, ct] = value.split('.');
    const key = keyId ? this.keys.get(keyId) : undefined;
    if (version !== 'v1' || !key || !iv || !tag || ct === undefined) throw new Error('Unreadable encrypted field');
    const decipher = createDecipheriv('aes-256-gcm', key, Buffer.from(iv, 'base64url'));
    decipher.setAuthTag(Buffer.from(tag, 'base64url'));
    return Buffer.concat([decipher.update(Buffer.from(ct, 'base64url')), decipher.final()]).toString('utf8');
  }
}
