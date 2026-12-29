import { inject } from '@angular/core';
import { type CanActivateFn, Router } from '@angular/router';
import type { Me, Role } from '@qqerescala/regras';
import { Session } from './session';

/** Para onde mandar quem não pode ver a rota; `null` libera. A autorização de verdade é do Worker. */
export function redirectFor(me: Me | null, path: string, roles?: readonly Role[], delegable = false): string | null {
  if (!me) return '/entrar';
  if (me.mfa_pendente) return path === 'codigo' ? null : '/codigo';
  if (path === 'codigo') return '/';
  if (me.trocar_senha && path !== 'senha') return '/senha';
  if (me.ativar_mfa && me.perfil !== 'funcionario' && path !== 'verificacao' && path !== 'senha') return '/verificacao';
  if (roles && !roles.includes(me.perfil)) {
    if (!(delegable && me.substitui)) return '/';
    if (me.ativar_mfa) return '/verificacao';
  }
  return null;
}

export const guard: CanActivateFn = async (route) => {
  const router = inject(Router);
  const me = await inject(Session).load();
  const roles = route.data['roles'] as Role[] | undefined;
  const target = redirectFor(me, route.routeConfig?.path ?? '', roles, !!route.data['delegable']);
  return target ? router.parseUrl(target) : true;
};
