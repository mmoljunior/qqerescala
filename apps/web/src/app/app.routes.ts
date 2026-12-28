import type { Routes } from '@angular/router';
import { guard } from './core/guard';
import { Login } from './pages/login';

export const routes: Routes = [
  { path: 'entrar', component: Login },
  { path: 'senha', canActivate: [guard], loadComponent: () => import('./pages/password').then((m) => m.Password) },
  {
    path: '',
    loadComponent: () => import('./pages/shell').then((m) => m.Shell),
    children: [
      { path: '', canActivate: [guard], loadComponent: () => import('./pages/home').then((m) => m.Home) },
    ],
  },
  { path: '**', redirectTo: '' },
];
