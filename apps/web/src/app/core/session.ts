import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Injectable, inject, signal } from '@angular/core';
import type { Me } from '@qqerescala/regras';
import { firstValueFrom } from 'rxjs';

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
    const me = await firstValueFrom(this.http.get<Me>('/api/auth/eu')).catch(() => null);
    this.me.set(me);
    return me;
  }

  async login(matricula: string, senha: string): Promise<void> {
    await firstValueFrom(this.http.post('/api/auth/login', { matricula, senha }));
    this.me.set(undefined);
    await this.load();
  }

  async changePassword(atual: string, nova: string): Promise<void> {
    await firstValueFrom(this.http.post('/api/auth/senha', { atual, nova }));
    this.me.set(undefined);
    await this.load();
  }

  async logout(): Promise<void> {
    await firstValueFrom(this.http.post('/api/auth/logout', {}));
    this.me.set(null);
  }
}
