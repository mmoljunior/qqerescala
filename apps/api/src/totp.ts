import { randomInt } from './security.ts';

const BASE32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const CODE_ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789';

const toBase64 = (bytes: Uint8Array): string => btoa(String.fromCharCode(...bytes));
const fromBase64 = (text: string) => Uint8Array.from(atob(text), (c) => c.charCodeAt(0));

export function base32Encode(bytes: Uint8Array): string {
  let bits = 0;
  let value = 0;
  let out = '';
  for (const byte of bytes) {
    value = ((value << 8) | byte) & 0xfff;
    bits += 8;
    while (bits >= 5) {
      out += BASE32[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits) out += BASE32[(value << (5 - bits)) & 31];
  return out;
}

function base32Decode(text: string): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(Math.floor((text.length * 5) / 8));
  let bits = 0;
  let value = 0;
  let at = 0;
  for (const char of text) {
    value = ((value << 5) | BASE32.indexOf(char)) & 0xfff;
    bits += 5;
    if (bits >= 8) {
      out[at++] = (value >>> (bits - 8)) & 0xff;
      bits -= 8;
    }
  }
  return out;
}

export const totpStep = (time = Date.now()): number => Math.floor(time / 30_000);

export async function totpCode(secret: string, step: number, digits = 6): Promise<string> {
  const counter = new ArrayBuffer(8);
  new DataView(counter).setBigUint64(0, BigInt(step));
  const key = await crypto.subtle.importKey('raw', base32Decode(secret), { name: 'HMAC', hash: 'SHA-1' }, false, ['sign']);
  const mac = new Uint8Array(await crypto.subtle.sign('HMAC', key, counter));
  const offset = mac[mac.length - 1] & 0xf;
  const number = new DataView(mac.buffer).getUint32(offset) & 0x7fffffff;
  return String(number % 10 ** digits).padStart(digits, '0');
}

/** O passo em que o código vale (atual, anterior ou seguinte), ou `null`. */
export async function matchStep(secret: string, code: string, time = Date.now()): Promise<number | null> {
  const current = totpStep(time);
  for (const step of [current - 1, current, current + 1]) {
    if ((await totpCode(secret, step)) === code) return step;
  }
  return null;
}

export const newSecret = (): string => base32Encode(crypto.getRandomValues(new Uint8Array(20)));

export const otpauthUri = (secret: string, matricula: string): string =>
  `otpauth://totp/qqerescala:${matricula}?secret=${secret}&issuer=qqerescala&digits=6&period=30`;

/** `key` é a `MFA_KEY`: 32 bytes em base64. Sem ela, falha em vez de gravar sem cifra. */
async function aesKey(key: string): Promise<CryptoKey> {
  const raw = fromBase64(key);
  if (raw.length !== 32) throw new Error('MFA_KEY precisa ter 32 bytes em base64.');
  return crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt']);
}

export async function encryptSecret(secret: string, key: string): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const data = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await aesKey(key), new TextEncoder().encode(secret));
  return `${toBase64(iv)}.${toBase64(new Uint8Array(data))}`;
}

export async function decryptSecret(stored: string, key: string): Promise<string> {
  const [iv, data] = stored.split('.');
  const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: fromBase64(iv) }, await aesKey(key), fromBase64(data));
  return new TextDecoder().decode(plain);
}

const block = () => Array.from({ length: 5 }, () => CODE_ALPHABET[randomInt(CODE_ALPHABET.length)]).join('');

export const newBackupCodes = (): string[] => Array.from({ length: 8 }, () => `${block()}-${block()}`);

export const normalizeCode = (code: string): string => code.toLowerCase().replace(/[\s-]/g, '');
