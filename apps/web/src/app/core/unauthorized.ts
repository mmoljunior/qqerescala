import { HttpErrorResponse, type HttpInterceptorFn } from '@angular/common/http';
import { inject } from '@angular/core';
import { Router } from '@angular/router';
import { catchError, throwError } from 'rxjs';
import { clearLocal } from './offline';
import { Session } from './session';

/** Sessão encerrada no meio do uso: volta para o login. */
export const unauthorized: HttpInterceptorFn = (request, next) => {
  const session = inject(Session);
  const router = inject(Router);
  return next(request).pipe(
    catchError((error: unknown) => {
      const expired = error instanceof HttpErrorResponse && error.status === 401;
      if (expired && !/\/api\/auth\/(login|eu)$/.test(request.url)) {
        clearLocal();
        session.me.set(null);
        void router.navigateByUrl('/entrar');
      }
      return throwError(() => error);
    }),
  );
};
