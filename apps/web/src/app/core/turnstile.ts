interface Turnstile {
  render(element: HTMLElement, options: Record<string, unknown>): string;
  reset(id: string): void;
}

const SRC = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';

function load(): Promise<Turnstile> {
  const ready = () => (window as unknown as { turnstile?: Turnstile }).turnstile;
  const current = ready();
  if (current) return Promise.resolve(current);
  return new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = SRC;
    script.async = true;
    script.onload = () => resolve(ready()!);
    script.onerror = () => {
      script.remove();
      reject(new Error('turnstile'));
    };
    document.head.append(script);
  });
}

/** Desenha o desafio e devolve a função que o reinicia (cada token vale uma vez). */
export async function renderTurnstile(
  element: HTMLElement,
  sitekey: string,
  onToken: (token: string) => void,
): Promise<() => void> {
  const turnstile = await load();
  const id = turnstile.render(element, { sitekey, callback: onToken, 'expired-callback': () => onToken('') });
  return () => {
    onToken('');
    turnstile.reset(id);
  };
}
