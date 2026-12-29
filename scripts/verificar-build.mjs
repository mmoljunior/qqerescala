// Falha se a pasta publicada tiver mapa de código, arquivo de ambiente ou algo com cara de chave.
import { readFileSync, readdirSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../apps/web/dist/web/browser/', import.meta.url));
const walk = (dir) =>
  readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(join(dir, e.name)) : [join(dir, e.name)]));

const FORBIDDEN_NAMES = /(\.map|\.pem|\.key)$|(^|[\\/])\.(env|dev\.vars)/;
const SECRETS = [
  /-----BEGIN [A-Z ]*PRIVATE KEY-----/,
  /eyJ[\w-]{10,}\.eyJ[\w-]{10,}\./,
  /AKIA[0-9A-Z]{16}/,
  /sk_(live|test)_[0-9a-zA-Z]{16,}/,
  /MFA_KEY|TURNSTILE_SECRET/,
];

const problems = walk(root).flatMap((path) => {
  const name = relative(root, path);
  if (FORBIDDEN_NAMES.test(name)) return [`${name}: arquivo que não deve ser publicado`];
  const text = readFileSync(path, 'latin1');
  return SECRETS.filter((pattern) => pattern.test(text)).map((pattern) => `${name}: parece conter ${pattern}`);
});

if (problems.length) {
  console.error(problems.join('\n'));
  process.exit(1);
}
console.log('Build sem mapas nem segredos.');
