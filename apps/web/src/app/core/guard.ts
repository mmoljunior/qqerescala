import { inject } from '@angular/core';
import { type CanActivateFn, Router } from '@angular/router';
import type { Me, Role } from '@qqerescala/regras';
import { Session } from './session';

/** Para onde mandar quem não pode ver a rota; `null` libera. A autorização de verdade é do Worker. */
export function redirectFor(me: Me | null, path: string, roles?: readonly Role[]): string | null {
  if (!me) return '/entrar';
  if (me.trocar_senha && path !== 'senha') return '/senha';
  if (roles && !roles.includes(me.perfil)) return '/';
  return null;
}

export const guard: CanActivateFn = async (route) => {
  const router = inject(Router);
  const me = await inject(Session).load();
  const roles = route.data['roles'] as Role[] | undefined;
  const target = redirectFor(me, route.routeConfig?.path ?? '', roles);
  return target ? router.parseUrl(target) : true;
};
