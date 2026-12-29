import type { Field, Row } from './fields';

export interface Link {
  setor_id: string;
  principal: boolean;
}

export function emptyModel(fields: readonly Field[]): Row {
  const model: Row = { ativo: true };
  for (const f of fields) {
    model[f.key] = f.initial ?? (f.type === 'multi' || f.type === 'links' ? [] : f.type === 'bool' ? false : '');
  }
  return model;
}

/** Valores de inputs são texto: converte para o que a API espera. */
export function toPayload(fields: readonly Field[], model: Row): Row {
  const payload: Row = { ativo: !!model['ativo'] };
  if (model['atualizado_em']) payload['atualizado_em'] = model['atualizado_em'];
  for (const f of fields) {
    const value = model[f.key];
    if (f.type === 'int' || f.type === 'hours') {
      const empty = value === '' || value === null || value === undefined;
      payload[f.key] = empty ? null : Math.round(Number(value) * (f.type === 'hours' ? 60 : 1));
    } else if (f.type === 'bool') payload[f.key] = !!value;
    else payload[f.key] = value;
  }
  return payload;
}

export function fromRow(fields: readonly Field[], row: Row): Row {
  const model: Row = { ...row, ativo: !!row['ativo'] };
  for (const f of fields) {
    const value = row[f.key];
    if (f.type === 'hours') model[f.key] = value === null ? '' : Number(value) / 60;
    else if (f.type === 'bool') model[f.key] = !!value;
    else model[f.key] = value ?? '';
  }
  return model;
}

export function toggle(list: readonly string[], value: string): string[] {
  return list.includes(value) ? list.filter((v) => v !== value) : [...list, value];
}

/** Mantém exatamente um setor principal quando há algum. */
export function toggleLink(links: readonly Link[], sector: string): Link[] {
  const next = links.some((l) => l.setor_id === sector)
    ? links.filter((l) => l.setor_id !== sector)
    : [...links, { setor_id: sector, principal: false }];
  if (next.length && !next.some((l) => l.principal)) return next.map((l, i) => ({ ...l, principal: i === 0 }));
  return next;
}

export function setPrincipal(links: readonly Link[], sector: string): Link[] {
  return links.map((l) => ({ ...l, principal: l.setor_id === sector }));
}

/** Põe o registro gravado na lista sem buscar de novo, na ordem que a API usa. */
export function upsert(rows: readonly Row[], saved: Row): Row[] {
  const next = rows.some((r) => r['id'] === saved['id'])
    ? rows.map((r) => (r['id'] === saved['id'] ? saved : r))
    : [...rows, saved];
  const by = (field: string) => (a: Row, b: Row) => String(a[field]).localeCompare(String(b[field]));
  if ('data_ini' in saved) return next.sort(by('data_ini')).reverse();
  if ('data' in saved) return next.sort(by('data'));
  if ('nome' in saved) return next.sort(by('nome'));
  return next;
}
