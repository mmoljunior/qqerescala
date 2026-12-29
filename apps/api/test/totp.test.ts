import { describe, expect, it } from 'vitest';
import {
  base32Encode, decryptSecret, encryptSecret, matchStep, newBackupCodes, newSecret, normalizeCode, totpCode, totpStep,
} from '../src/totp.ts';

// Segredo dos vetores SHA-1 da RFC 6238.
const SECRET = base32Encode(new TextEncoder().encode('12345678901234567890'));
const KEY = btoa('0123456789abcdef0123456789abcdef');

describe('TOTP', () => {
  it('confere com os vetores da RFC 6238', async () => {
    const vectors = [
      [59, '94287082'], [1111111109, '07081804'], [1111111111, '14050471'],
      [1234567890, '89005924'], [2000000000, '69279037'], [20000000000, '65353130'],
    ] as const;
    for (const [seconds, code] of vectors) {
      expect(await totpCode(SECRET, totpStep(seconds * 1000), 8)).toBe(code);
    }
  });

  it('aceita um passo antes e um depois, e nada além', async () => {
    const time = 1_700_000_000_000;
    const step = totpStep(time);
    for (const offset of [-1, 0, 1]) {
      expect(await matchStep(SECRET, await totpCode(SECRET, step + offset), time)).toBe(step + offset);
    }
    expect(await matchStep(SECRET, await totpCode(SECRET, step + 2), time)).toBeNull();
    expect(await matchStep(SECRET, 'abc', time)).toBeNull();
  });

  it('cifra o segredo e devolve o mesmo texto', async () => {
    const secret = newSecret();
    expect(secret).toMatch(/^[A-Z2-7]{32}$/);
    const stored = await encryptSecret(secret, KEY);
    expect(stored).not.toContain(secret);
    expect(await decryptSecret(stored, KEY)).toBe(secret);
    expect(await encryptSecret(secret, KEY)).not.toBe(stored); // vetor novo a cada gravação
    await expect(encryptSecret(secret, btoa('curta'))).rejects.toThrow('MFA_KEY');
  });

  it('gera 8 códigos de reserva distintos e ignora espaço, hífen e caixa', () => {
    const codes = newBackupCodes();
    expect(new Set(codes).size).toBe(8);
    for (const code of codes) expect(code).toMatch(/^[a-z2-9]{5}-[a-z2-9]{5}$/);
    expect(normalizeCode(' ABcde-fghjk ')).toBe('abcdefghjk');
  });
});
