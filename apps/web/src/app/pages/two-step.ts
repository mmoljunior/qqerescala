import { HttpClient } from '@angular/common/http';
import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import qrcode from 'qrcode-generator';
import { firstValueFrom } from 'rxjs';
import { Session, toFailure } from '../core/session';

interface Setup {
  chave: string;
  uri: string;
  image: string;
}

@Component({
  selector: 'app-two-step',
  imports: [RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <main>
      <h1>Verificação em duas etapas</h1>
      @if (error()) { <p class="error" role="alert">{{ error() }}</p> }

      @if (codes().length) {
        <div class="card warn" role="alert">
          <p>Guarde estes códigos de reserva. Cada um vale uma vez e eles não serão exibidos de novo.</p>
          <ul class="codes">@for (code of codes(); track code) { <li>{{ code }}</li> }</ul>
          <button class="primary" type="button" (click)="finish()">Já guardei</button>
        </div>
      } @else if (session.me()?.mfa_ativo) {
        <p class="ok">A verificação em duas etapas está ativa.</p>
        @if (session.me()?.perfil === 'funcionario' && !session.me()?.substitui) {
          <form class="card" (submit)="disable($event, off.value)">
            <label>Código para desativar <input #off autocomplete="one-time-code" autocapitalize="none" required /></label>
            <button type="submit" [disabled]="busy()">Desativar</button>
          </form>
        }
        <a routerLink="/">Voltar ao início</a>
      } @else if (setup(); as s) {
        <form class="card" (submit)="activate($event, codigo.value)">
          <p>Leia o QR code no aplicativo autenticador ou digite a chave.</p>
          <img class="qr" [src]="s.image" alt="QR code para o aplicativo autenticador" width="200" height="200" />
          <p class="key">{{ s.chave }}</p>
          <a [href]="s.uri">Abrir no autenticador deste aparelho</a>
          <label>Código de 6 dígitos <input #codigo inputmode="numeric" autocomplete="one-time-code" required /></label>
          <button class="primary" type="submit" [disabled]="busy()">Ativar</button>
          <button type="button" (click)="leave()">Sair</button>
        </form>
      } @else {
        <div class="card">
          @if (session.me()?.ativar_mfa) { <p class="warn">Seu perfil exige esta verificação para continuar.</p> }
          <p>Além da senha, o login pede um código do aplicativo autenticador no celular.</p>
          <button class="primary" type="button" [disabled]="busy()" (click)="start()">Começar</button>
          <button type="button" (click)="leave()">Sair</button>
        </div>
      }
    </main>
  `,
})
export class TwoStep {
  readonly session = inject(Session);
  private readonly http = inject(HttpClient);
  private readonly router = inject(Router);
  readonly setup = signal<Setup | null>(null);
  readonly codes = signal<string[]>([]);
  readonly error = signal('');
  readonly busy = signal(false);

  private async run(action: () => Promise<void>): Promise<void> {
    this.busy.set(true);
    this.error.set('');
    try {
      await action();
    } catch (failure) {
      this.error.set(toFailure(failure).erro);
    } finally {
      this.busy.set(false);
    }
  }

  start(): Promise<void> {
    return this.run(async () => {
      const { chave, uri } = await firstValueFrom(this.http.post<{ chave: string; uri: string }>('/api/auth/mfa/iniciar', {}));
      const qr = qrcode(0, 'M');
      qr.addData(uri);
      qr.make();
      // GIF em data: é o que a CSP (`img-src 'self' data:`) e o sanitizador do Angular aceitam.
      this.setup.set({ chave, uri, image: qr.createDataURL(4, 8) });
    });
  }

  activate(event: Event, codigo: string): Promise<void> {
    event.preventDefault();
    return this.run(async () => {
      const result = await firstValueFrom(this.http.post<{ codigos: string[] }>('/api/auth/mfa/ativar', { codigo }));
      this.codes.set(result.codigos);
    });
  }

  disable(event: Event, codigo: string): Promise<void> {
    event.preventDefault();
    return this.run(async () => {
      await firstValueFrom(this.http.post('/api/auth/mfa/desativar', { codigo }));
      this.setup.set(null);
      await this.session.refresh();
    });
  }

  async finish(): Promise<void> {
    await this.session.refresh();
    this.codes.set([]);
    await this.router.navigateByUrl('/');
  }

  async leave(): Promise<void> {
    await this.session.logout();
    await this.router.navigateByUrl('/entrar');
  }
}
