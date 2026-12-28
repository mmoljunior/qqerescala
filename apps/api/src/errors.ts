import { ValidationError } from '@qqerescala/regras';
import type { ErrorHandler } from 'hono';
import { HTTPException } from 'hono/http-exception';
import type { AppContext } from './env.ts';

export const notFound = () => new HTTPException(404, { message: 'Registro não encontrado.' });
export const conflict = () => new HTTPException(409, { message: 'Alguém gravou antes. Recarregue e tente de novo.' });

export const onError: ErrorHandler<AppContext> = (error, c) => {
  if (error instanceof ValidationError) return c.json({ erro: error.message, campos: error.fields }, 400);
  if (error instanceof HTTPException) return c.json({ erro: error.message }, error.status);
  const unique = /UNIQUE constraint failed: \w+\.org_id, \w+\.(\w+)/.exec(error.message);
  if (unique) {
    return c.json({ erro: 'Dados inválidos.', campos: { [unique[1]]: 'Já existe um cadastro com este valor.' } }, 400);
  }
  console.error(error.name); // sem corpo nem dados pessoais no log
  return c.json({ erro: 'Erro interno.' }, 500);
};
