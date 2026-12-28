/** Iniciais do primeiro e do último nome, sem acentos. */
export function initials(name: string): string {
  const words = name
    .normalize('NFD')
    .replace(/[^A-Za-z\s]/g, '')
    .toUpperCase()
    .split(/\s+/)
    .filter(Boolean);
  const first = words[0] ?? 'X';
  const last = words.length > 1 ? words[words.length - 1] : first.slice(1);
  return first[0] + (last[0] ?? 'X');
}
