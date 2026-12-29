import type { Me } from '@qqerescala/regras';

export interface Env {
  DB: D1Database;
}

export interface Session extends Me {
  org_id: string;
  token_hash: string;
  /** Setores recebidos por delegação que vale hoje, cada um com o titular. */
  delegados: Record<string, string>;
}

export type AppContext = { Bindings: Env; Variables: { session: Session } };
