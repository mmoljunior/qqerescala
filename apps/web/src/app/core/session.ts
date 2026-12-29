import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Injectable, inject, signal } from '@angular/core';
import type { Me } from '@qqerescala/regras';
import { firstValueFrom } from 'rxjs';
import { clearLocal, readLocal, saveLocal } from './offline';

export interface ApiFailure {
  erro: string;
  campos: Record<string, string>;
}

export function toFailure(error: unknown): ApiFailure {
  const body = error instanceof HttpErrorResponse ? (error.error as Partial<ApiFailure> | null) : null;
  return { erro: body?.erro ?? 'Sem conexão. Tente de novo.', campos: body?.campos ?? {} };
}

@Injectable({ providedIn: 'root' })
export class Session {
  private readonly http = inject(HttpClient);
  /** `undefined` enquanto não se sabe; `null` sem sessão. */
  readonly me = signal<Me | null | undefined>(undefined);

  async load(): Promise<Me | null> {
    const current = this.me();
    if (current !== undefined) return current;
    let me: Me | null;
    try {
      me = await firstValueFrom(this.http.get<Me>('/api/auth/eu'));
      saveLocal('eu', me);
    } catch (error) {
      // Sem conexão vale quem entrou por último neste aparelho; o Worker continua decidindo o que entrega.
      me = error instanceof HttpErrorResponse && error.status === 0 ? readLocal<Me>('eu') : null;
    }
    this.me.set(me);
    return me;
  }

  async login(matricula: string, senha: string, turnstile = ''): Promise<void> {
    const body = { matricula, senha, ...(turnstile ? { turnstile } : {}) };
    await firstValueFrom(this.http.post('/api/auth/login', body));
    // Aparelho compartilhado: nada de quem entrou antes fica para a próxima pessoa.
    clearLocal();
    await this.refresh();
  }

  async changePassword(atual: string, nova: string): Promise<void> {
    await firstValueFrom(this.http.post('/api/auth/senha', { atual, nova }));
    await this.refresh();
  }

  /** Relê quem está na sessão depois de algo que muda o que ela pode fazer. */
  async refresh(): Promise<void> {
    this.me.set(undefined);
    await this.load();
  }

  async logout(): Promise<void> {
    clearLocal();
    await firstValueFrom(this.http.post('/api/auth/logout', {})).catch(() => undefined);
    this.me.set(null);
  }
}
