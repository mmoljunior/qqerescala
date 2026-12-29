import { Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { HTTPException } from 'hono/http-exception';
import { secureHeaders } from 'hono/secure-headers';
import { auth } from './auth.ts';
import { minhaEscala, publica } from './consulta.ts';
import { delegacoes } from './delegacoes.ts';
import { escalas } from './escalas.ts';
import './excecoes.ts';
import type { AppContext } from './env.ts';
import { onError } from './errors.ts';
import { funcionarios } from './funcionarios.ts';
import { mfa } from './mfa.ts';
import { indisponibilidades } from './indisponibilidades.ts';
import { coberturas, feriados, regimes, setores, turnos } from './recursos.ts';

const app = new Hono<AppContext>().basePath('/api');

app.use(secureHeaders({ strictTransportSecurity: 'max-age=31536000; includeSubDomains' }));
// Só o preenchimento em lote manda um corpo grande (60 pessoas × 31 dias).
const small = bodyLimit({ maxSize: 16 * 1024 });
const large = bodyLimit({ maxSize: 256 * 1024 });
app.use((c, next) => (c.req.path.endsWith('/lote') ? large : small)(c, next));
app.use(async (c, next) => {
  // Junto do SameSite=Strict, impede que um formulário de outro site grave dados.
  const writes = c.req.method === 'POST' || c.req.method === 'PUT';
  const json = c.req.header('Content-Type')?.startsWith('application/json');
  if (writes && !json) throw new HTTPException(415, { message: 'Envie os dados em JSON.' });
  await next();
  c.header('Cache-Control', 'no-store');
});

app.route('/auth', auth);
app.route('/auth/mfa', mfa);
app.route('/funcionarios', funcionarios);
app.route('/setores', setores);
app.route('/turnos', turnos);
app.route('/regimes', regimes);
app.route('/coberturas', coberturas);
app.route('/feriados', feriados);
app.route('/indisponibilidades', indisponibilidades);
app.route('/escalas', escalas);
app.route('/minha-escala', minhaEscala);
app.route('/publica', publica);
app.route('/delegacoes', delegacoes);
app.notFound((c) => c.json({ erro: 'Rota não encontrada.' }, 404));
app.onError(onError);

export default app;
