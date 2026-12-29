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
  it('prende no código enquanto a sessão está pendente', () => {
    expect(redirectFor(me({ mfa_pendente: true }), '')).toBe('/codigo');
    expect(redirectFor(me({ mfa_pendente: true }), 'codigo')).toBeNull();
    expect(redirectFor(me(), 'codigo')).toBe('/');
  });
  it('leva a gestão sem MFA à ativação, depois da troca de senha', () => {
    const manager = me({ perfil: 'gestor', ativar_mfa: true });
    expect(redirectFor(manager, '')).toBe('/verificacao');
    expect(redirectFor(manager, 'verificacao')).toBeNull();
    expect(redirectFor(manager, 'senha')).toBeNull();
    expect(redirectFor({ ...manager, trocar_senha: true }, 'verificacao')).toBe('/senha');
  });
  it('o substituto sem MFA só é desviado nas telas de gestão', () => {
    const substitute = me({ substitui: true, ativar_mfa: true });
    expect(redirectFor(substitute, '')).toBeNull();
    expect(redirectFor(substitute, 'escala', ['admin', 'gestor'], true)).toBe('/verificacao');
  });
});
