import { REGISTRIES } from './fields';
import { emptyModel, fromRow, setPrincipal, toPayload, toggleLink } from './model';

describe('modelo do cadastro', () => {
  const { fields } = REGISTRIES.regimes;

  it('converte horas em minutos e vazio em nulo', () => {
    const model = { ...emptyModel(fields), nome: '6h', horas_dia_min: '6', max_dia_min: '12', descanso_min_h: '' };
    expect(toPayload(fields, model)).toMatchObject({ horas_dia_min: 360, max_dia_min: 720, descanso_min_h: null });
  });

  it('volta de minutos para horas e guarda o atualizado_em', () => {
    const model = fromRow(fields, { max_dia_min: 720, horas_dia_min: null, ativo: 1, atualizado_em: 'x' });
    expect(model).toMatchObject({ max_dia_min: 12, horas_dia_min: '', ativo: true });
    expect(toPayload(fields, model)['atualizado_em']).toBe('x');
  });

  it('mantém um único setor principal', () => {
    const one = toggleLink([], 'a');
    expect(one).toEqual([{ setor_id: 'a', principal: true }]);
    const two = toggleLink(one, 'b');
    expect(setPrincipal(two, 'b').filter((l) => l.principal)).toEqual([{ setor_id: 'b', principal: true }]);
    expect(toggleLink(two, 'a')).toEqual([{ setor_id: 'b', principal: true }]);
  });
});
