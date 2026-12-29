/** O pouco que fica no aparelho para consultar sem conexão. Tudo sai no logout. */
const PREFIX = 'qq:';

export function saveLocal(key: string, value: unknown): void {
  try {
    localStorage.setItem(PREFIX + key, JSON.stringify(value));
  } catch {
    // Sem espaço ou armazenamento bloqueado: só não haverá consulta sem conexão.
  }
}

export function readLocal<T>(key: string): T | null {
  try {
    return JSON.parse(localStorage.getItem(PREFIX + key) ?? 'null') as T | null;
  } catch {
    return null;
  }
}

export function clearLocal(): void {
  try {
    Object.keys(localStorage).filter((k) => k.startsWith(PREFIX)).forEach((k) => localStorage.removeItem(k));
  } catch {
    // Armazenamento bloqueado: não há o que apagar.
  }
}
