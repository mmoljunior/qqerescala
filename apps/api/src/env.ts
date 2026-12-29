import type { Me } from '@qqerescala/regras';

export interface Env {
  DB: D1Database;
  /** 32 bytes em base64; cifra o segredo do autenticador. */
  MFA_KEY: string;
  LIMITE_PUBLICO: RateLimit;
  LIMITE_LOGIN: RateLimit;
}

export interface Session extends Me {
  org_id: string;
  token_hash: string;
  mfa_ativo: boolean;
  mfa_pendente: boolean;
  /** Setores recebidos por delegação que vale hoje, cada um com o titular. */
  delegados: Record<string, string>;
}

export type AppContext = { Bindings: Env; Variables: { session: Session } };
