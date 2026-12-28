import type { Me } from '@qqerescala/regras';

export interface Env {
  DB: D1Database;
}

export interface Session extends Me {
  org_id: string;
  token_hash: string;
}

export type AppContext = { Bindings: Env; Variables: { session: Session } };
