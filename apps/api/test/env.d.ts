declare namespace Cloudflare {
  interface Env {
    DB: D1Database;
    MFA_KEY: string;
    LIMITE_PUBLICO: RateLimit;
    LIMITE_LOGIN: RateLimit;
    TEST_MIGRATIONS: import('cloudflare:test').D1Migration[];
  }
}
