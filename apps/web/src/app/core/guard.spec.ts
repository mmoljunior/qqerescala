import type { Me } from '@qqerescala/regras';
import { redirectFor } from './guard';

const me = (extra: Partial<Me> = {}): Me => ({
  id: '1', nome: 'Ana', matricula: 'AS482', perfil: 'funcionario', trocar_senha: false, ...extra,
});

describe('redirectFor', () => {
  it('manda quem não tem sessão para o login', () => {
    expect(redirectFor(null, '')).toBe('/entrar');
  });
  it('prende na troca de senha enquanto ela for obrigatória', () => {
    expect(redirectFor(me({ trocar_senha: true }), '')).toBe('/senha');
    expect(redirectFor(me({ trocar_senha: true }), 'senha')).toBeNull();
  });
  it('tira o funcionário das telas de cadastro', () => {
    expect(redirectFor(me(), 'cadastros/setores', ['admin', 'gestor'])).toBe('/');
    expect(redirectFor(me({ perfil: 'gestor' }), 'cadastros/setores', ['admin', 'gestor'])).toBeNull();
  });
});
