import { isDevMode } from '@angular/core';
import { bootstrapApplication } from '@angular/platform-browser';
import { appConfig } from './app/app.config';
import { App } from './app/app';

bootstrapApplication(App, appConfig)
  .catch((err) => console.error(err));

// O service worker só existe no build de produção, gerado por scripts/gerar-sw.mjs.
if ('serviceWorker' in navigator && !isDevMode()) {
  void navigator.serviceWorker.register('/sw.js').catch(() => undefined);
}
