import {
  ApplicationConfig,
  inject,
  isDevMode,
  provideAppInitializer,
  provideBrowserGlobalErrorListeners,
} from '@angular/core';
import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { provideRouter } from '@angular/router';
import { credentialsInterceptor } from './core/interceptors/credentials.interceptor';
import { refreshTokenInterceptor } from './core/interceptors/refresh-token.interceptor';
import { mockAuthInterceptor } from './core/services/mock-auth.interceptor';
import { AuthService } from './core/services/auth.service';
import { routes } from './app.routes';

export const appConfig: ApplicationConfig = {
  providers: [
    provideBrowserGlobalErrorListeners(),
    provideRouter(routes),
    provideHttpClient(
      withInterceptors([
        credentialsInterceptor,
        refreshTokenInterceptor,
        ...(isDevMode() ? [mockAuthInterceptor] : []),
      ])
    ),
    provideAppInitializer(() => inject(AuthService).checkSession()),
  ],
};
