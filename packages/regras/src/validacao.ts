import { isDate } from './calendario';

export type FieldErrors = Record<string, string>;

export class ValidationError extends Error {
  readonly fields: FieldErrors;
  constructor(fields: FieldErrors) {
    super('Dados inválidos.');
    this.fields = fields;
  }
}

/** Lê só os campos pedidos: o que o cliente enviar a mais é ignorado. */
export class Reader {
  private readonly data: Record<string, unknown>;
  private readonly errors: FieldErrors = {};

  constructor(body: unknown) {
    this.data = typeof body === 'object' && body !== null ? (body as Record<string, unknown>) : {};
  }

  text(field: string, max = 80): string {
    const value = this.data[field];
    const text = typeof value === 'string' ? value.trim() : '';
    if (!text) this.fail(field, 'Preencha este campo.');
    else if (text.length > max) this.fail(field, `Use no máximo ${max} caracteres.`);
    return text;
  }

  oneOf<T extends string>(field: string, options: readonly T[]): T {
    const value = this.data[field];
    if (!options.includes(value as T)) this.fail(field, 'Escolha uma das opções.');
    return value as T;
  }

  flag(field: string, fallback: boolean): number {
    const value = this.data[field];
    if (value === undefined) return fallback ? 1 : 0;
    if (typeof value !== 'boolean' && value !== 0 && value !== 1) this.fail(field, 'Valor inválido.');
    return value ? 1 : 0;
  }

  int(field: string, min: number, max: number): number {
    const value = this.data[field];
    if (!Number.isInteger(value) || (value as number) < min || (value as number) > max) {
      this.fail(field, `Informe um número inteiro de ${min} a ${max}.`);
    }
    return value as number;
  }

  optionalInt(field: string, min: number, max: number): number | null {
    const value = this.data[field];
    return value === undefined || value === null || value === '' ? null : this.int(field, min, max);
  }

  time(field: string): string {
    const value = this.data[field];
    if (typeof value !== 'string' || !/^([01]\d|2[0-3]):[0-5]\d$/.test(value)) {
      this.fail(field, 'Use o formato HH:MM.');
    }
    return value as string;
  }

  date(field: string): string {
    const value = this.data[field];
    if (typeof value !== 'string' || !isDate(value)) {
      this.fail(field, 'Informe uma data válida.');
      return '';
    }
    return value;
  }

  /** Texto livre que pode ficar vazio. */
  optionalText(field: string, max: number): string {
    const value = this.data[field];
    return value === undefined || value === null || value === '' ? '' : this.text(field, max);
  }

  optionalId(field: string): string | null {
    const value = this.data[field];
    return value === undefined || value === null || value === '' ? null : this.text(field, 40);
  }

  list(field: string, max = 50): unknown[] {
    const value = this.data[field] ?? [];
    if (!Array.isArray(value) || value.length > max) {
      this.fail(field, 'Lista inválida.');
      return [];
    }
    return value;
  }

  fail(field: string, message: string): void {
    this.errors[field] ??= message;
  }

  done(): void {
    if (Object.keys(this.errors).length) throw new ValidationError(this.errors);
  }
}
