// Cria a organização (se faltar) e um administrador com senha inicial aleatória.
// Uso, na raiz: npm run criar-admin -- "Nome Completo" [--remote]
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { hashPassword, randomInt, randomPassword } from '../../../apps/api/src/security.ts';
import { initials } from '../../regras/src/matricula.ts';

const args = process.argv.slice(2);
const target = args.includes('--remote') ? '--remote' : '--local';
const name = args.find((a) => !a.startsWith('--'))?.trim();
if (!name) throw new Error('Informe o nome: npm run criar-admin -- "Nome Completo"');

const quote = (text: string) => `'${text.replace(/'/g, "''")}'`;
const stamp = quote(new Date().toISOString());
const matricula = initials(name) + String(randomInt(1000)).padStart(3, '0');
const senha = randomPassword();
const sql = `
INSERT INTO organizacoes (id, nome, criado_em, atualizado_em)
  SELECT ${quote(randomUUID())}, 'Minha organização', ${stamp}, ${stamp}
  WHERE NOT EXISTS (SELECT 1 FROM organizacoes);
INSERT INTO funcionarios (id, org_id, matricula, nome, funcao, perfil, fim_de_semana, escalavel, senha_hash, trocar_senha, criado_em, atualizado_em)
  SELECT ${quote(randomUUID())}, id, ${quote(matricula)}, ${quote(name)}, 'Administrador', 'admin', 'nao', 0,
    ${quote(await hashPassword(senha))}, 1, ${stamp}, ${stamp}
  FROM organizacoes LIMIT 1;
`;

const root = fileURLToPath(new URL('../../..', import.meta.url));
const file = join(tmpdir(), `criar-admin-${randomUUID()}.sql`);
writeFileSync(file, sql);
try {
  execFileSync(
    process.execPath,
    [join(root, 'node_modules/wrangler/bin/wrangler.js'), 'd1', 'execute', 'DB', target, '--yes', '--file', file],
    { cwd: root, stdio: 'inherit' },
  );
} finally {
  rmSync(file, { force: true });
}
console.log(`\nMatrícula: ${matricula}\nSenha inicial (anote, não será exibida de novo): ${senha}\n`);
