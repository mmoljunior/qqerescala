import type { Routes } from '@angular/router';
import { guard } from './core/guard';
import { Login } from './pages/login';

const cadastro = (name: string) => ({
  path: `cadastros/${name}`,
  data: { name, roles: ['admin', 'gestor'] },
  canActivate: [guard],
  loadComponent: () => import('./registry/registry-page').then((m) => m.RegistryPage),
});

export const routes: Routes = [
  { path: 'entrar', component: Login },
  { path: 'publica/:token', loadComponent: () => import('./my/public-page').then((m) => m.PublicPage) },
  { path: 'senha', canActivate: [guard], loadComponent: () => import('./pages/password').then((m) => m.Password) },
  { path: 'codigo', canActivate: [guard], loadComponent: () => import('./pages/code').then((m) => m.Code) },
  { path: 'verificacao', canActivate: [guard], loadComponent: () => import('./pages/two-step').then((m) => m.TwoStep) },
  {
    path: '',
    loadComponent: () => import('./pages/shell').then((m) => m.Shell),
    children: [
      { path: '', canActivate: [guard], loadComponent: () => import('./pages/home').then((m) => m.Home) },
      {
        path: 'cadastros',
        data: { roles: ['admin', 'gestor'] },
        canActivate: [guard],
        loadComponent: () => import('./pages/registries').then((m) => m.Registries),
      },
      cadastro('funcionarios'),
      cadastro('setores'),
      cadastro('turnos'),
      cadastro('regimes'),
      cadastro('coberturas'),
      cadastro('feriados'),
      cadastro('indisponibilidades'),
      {
        path: 'dia',
        data: { roles: ['admin', 'gestor'], delegable: true },
        canActivate: [guard],
        loadComponent: () => import('./schedule/day-page').then((m) => m.DayPage),
      },
      {
        path: 'delegacoes',
        data: { roles: ['admin', 'gestor'] },
        canActivate: [guard],
        loadComponent: () => import('./pages/delegations').then((m) => m.Delegations),
      },
      {
        path: 'escala',
        data: { roles: ['admin', 'gestor'], delegable: true },
        canActivate: [guard],
        loadComponent: () => import('./schedule/schedule-page').then((m) => m.SchedulePage),
      },
    ],
  },
  { path: '**', redirectTo: '' },
];
