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
import { AuthService } from './bl/services/auth.service';
import { mockAuthInterceptor } from './dal/mocks/mock-auth.interceptor';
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
