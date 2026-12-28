const minutes = (time: string): number => Number(time.slice(0, 2)) * 60 + Number(time.slice(3));

/** Duração do turno; fim menor ou igual ao início significa que cruza a meia-noite. */
export function shiftDuration(start: string, end: string): { duracao_min: number; cruza_meia_noite: number } {
  const diff = minutes(end) - minutes(start);
  return diff > 0 ? { duracao_min: diff, cruza_meia_noite: 0 } : { duracao_min: diff + 1440, cruza_meia_noite: 1 };
}
