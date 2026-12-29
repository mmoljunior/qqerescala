import { HTTPException } from 'hono/http-exception';
import type { Env } from './env.ts';

const SITEVERIFY = 'https://challenges.cloudflare.com/turnstile/v0/siteverify';

/** Sem `TURNSTILE_SECRET` não há o que conferir. Na dúvida, recusa. */
export async function checkTurnstile(env: Env, token: string, ip: string): Promise<void> {
  if (!env.TURNSTILE_SECRET) return;
  const refused = new HTTPException(400, { message: 'Não deu para confirmar que você não é um robô. Tente de novo.' });
  if (!token || token.length > 2048) throw refused;
  let success = false;
  try {
    const res = await fetch(SITEVERIFY, {
      method: 'POST',
      body: new URLSearchParams({ secret: env.TURNSTILE_SECRET, response: token, remoteip: ip }),
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) throw new Error(String(res.status));
    success = ((await res.json()) as { success?: boolean }).success === true;
  } catch {
    throw new HTTPException(503, { message: 'A verificação está indisponível. Tente de novo em instantes.' });
  }
  if (!success) throw refused;
}
