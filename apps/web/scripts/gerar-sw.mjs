// Gera o service worker depois do build, com a lista dos arquivos publicados.
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../dist/web/browser/', import.meta.url));
const walk = (dir) =>
  readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(join(dir, e.name)) : [join(dir, e.name)]));
// Das fontes, só o alfabeto latino em woff2: é o que os aparelhos baixam em pt-BR.
const wanted = (file) =>
  !['sw.js', '_headers', 'index.html'].includes(file) && (!/\.woff2?$/.test(file) || /latin-\d.*\.woff2$/.test(file));
const files = walk(root)
  .map((path) => relative(root, path).replaceAll('\\', '/'))
  .filter(wanted)
  .sort();
const hash = createHash('sha256');
for (const file of [...files, 'index.html']) hash.update(readFileSync(join(root, file)));

writeFileSync(
  join(root, 'sw.js'),
  `const CACHE = 'qq-${hash.digest('hex').slice(0, 12)}';
const FILES = ${JSON.stringify(['/', ...files.map((f) => `/${f}`)])};
self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(FILES)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((key) => key !== CACHE).map((key) => caches.delete(key))))
      .then(() => self.clients.claim()),
  );
});
// A API nunca passa por aqui: os dados guardados são responsabilidade do app, que os apaga ao sair.
self.addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== location.origin || url.pathname.startsWith('/api/')) return;
  event.respondWith(
    request.mode === 'navigate'
      ? fetch(request).catch(() => caches.match('/'))
      : caches.match(request).then((hit) => hit ?? fetch(request)),
  );
});
`,
);
console.log(`sw.js: ${files.length + 1} arquivos`);
