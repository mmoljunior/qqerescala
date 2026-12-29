// Zera o MFA de uma pessoa, para o administrador único sem celular e sem códigos.
// Uso, na raiz: npm run zerar-mfa -- MATRICULA [--remote]
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const args = process.argv.slice(2);
const target = args.includes('--remote') ? '--remote' : '--local';
const matricula = args.find((a) => !a.startsWith('--'))?.trim().toUpperCase() ?? '';
// Só letras e números entram no texto do SQL.
if (!/^[A-Z0-9]{3,10}$/.test(matricula)) throw new Error('Informe a matrícula: npm run zerar-mfa -- AS482');

const person = `(SELECT id FROM funcionarios WHERE matricula = '${matricula}')`;
const sql = `
INSERT INTO historico (id, org_id, autor_id, entidade, entidade_id, acao, criado_em, atualizado_em)
  SELECT lower(hex(randomblob(16))), org_id, 'terminal', 'funcionarios', id, 'mfa_zerar',
    strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
  FROM funcionarios WHERE matricula = '${matricula}';
DELETE FROM mfa WHERE funcionario_id = ${person};
DELETE FROM sessoes WHERE funcionario_id = ${person};
`;

const root = fileURLToPath(new URL('../../..', import.meta.url));
execFileSync(
  process.execPath,
  [join(root, 'node_modules/wrangler/bin/wrangler.js'), 'd1', 'execute', 'DB', target, '--yes', '--command', sql],
  { cwd: root, stdio: 'inherit' },
);
