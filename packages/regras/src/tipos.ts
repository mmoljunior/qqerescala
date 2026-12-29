export const ROLES = ['admin', 'gestor', 'funcionario'] as const;
export type Role = (typeof ROLES)[number];

export const WEEKEND = ['nao', 'sim', 'alternado'] as const;
export type Weekend = (typeof WEEKEND)[number];

export const REGIME_TYPES = ['jornada', 'plantao'] as const;
export type RegimeType = (typeof REGIME_TYPES)[number];

export const COLORS = ['verde', 'azul', 'dourado', 'areia', 'cinza'] as const;
export type Color = (typeof COLORS)[number];

export interface Me {
  id: string;
  nome: string;
  matricula: string;
  perfil: Role;
  trocar_senha: boolean;
  /** Tem gestão temporária valendo hoje. */
  substitui?: boolean;
  mfa_ativo?: boolean;
  /** Perfil ou delegação exige MFA e ele ainda não foi ativado. */
  ativar_mfa?: boolean;
  /** Entrou com a senha e falta o código. */
  mfa_pendente?: boolean;
}
