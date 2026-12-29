import { createMiddleware } from 'hono/factory';
import { HTTPException } from 'hono/http-exception';
import type { AppContext } from './env.ts';

export const rateLimit = (binding: 'LIMITE_PUBLICO' | 'LIMITE_LOGIN') =>
  createMiddleware<AppContext>(async (c, next) => {
    const { success } = await c.env[binding].limit({ key: c.req.header('CF-Connecting-IP') ?? 'local' });
    if (!success) throw new HTTPException(429, { message: 'Muitos pedidos. Aguarde um minuto.' });
    await next();
  });
