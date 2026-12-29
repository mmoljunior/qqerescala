import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { readLocal, saveLocal } from './offline';
import { Session } from './session';

describe('sessão no aparelho', () => {
  it('entrar apaga o que ficou guardado de quem usou antes', async () => {
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] });
    const http = TestBed.inject(HttpTestingController);
    saveLocal('mes:2027-01', { de: 'outra pessoa' });
    const done = TestBed.inject(Session).login('AS482', 'senha');
    http.expectOne('/api/auth/login').flush(null);
    await Promise.resolve();
    await Promise.resolve();
    http.expectOne('/api/auth/eu').flush({ id: '1' });
    await done;
    expect(readLocal('mes:2027-01')).toBeNull();
  });
});
