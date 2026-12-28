import { describe, expect, it } from 'vitest';
import { Reader, ValidationError, initials, shiftDuration } from './index';

describe('shiftDuration', () => {
  it('calcula turno no mesmo dia', () => {
    expect(shiftDuration('07:00', '13:00')).toEqual({ duracao_min: 360, cruza_meia_noite: 0 });
  });
  it('calcula turno que cruza a meia-noite', () => {
    expect(shiftDuration('19:00', '07:00')).toEqual({ duracao_min: 720, cruza_meia_noite: 1 });
  });
});

describe('initials', () => {
  it('usa primeiro e último nome, sem acentos', () => {
    expect(initials('Lúcia de Souza Ávila')).toBe('LA');
  });
  it('completa quando há um nome só', () => {
    expect(initials('Ana')).toBe('AN');
  });
});

describe('Reader', () => {
  it('junta os erros de todos os campos', () => {
    const r = new Reader({ inicio: '25:00' });
    r.text('nome');
    r.time('inicio');
    expect(() => r.done()).toThrow(ValidationError);
    try {
      r.done();
    } catch (e) {
      expect(Object.keys((e as ValidationError).fields)).toEqual(['nome', 'inicio']);
    }
  });
});
