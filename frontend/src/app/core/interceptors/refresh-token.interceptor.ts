import { HttpErrorResponse, HttpInterceptorFn } from '@angular/common/http';
import { inject } from '@angular/core';
import { catchError, finalize, Observable, shareReplay, switchMap, throwError } from 'rxjs';
import { ApiError } from '../../shared/api/api.dto';
import { AuthHttpRepository } from '../../domains/auth/data/http/auth.http-repository';
import { AuthService } from '../../domains/auth/service/auth.service';

const publicAuthEndpoints = new Set([
  '/v1/auth/login',
  '/v1/auth/register',
  '/v1/auth/refresh',
  '/v1/auth/logout',
]);

let refreshInFlight$: Observable<unknown> | null = null;

export const refreshTokenInterceptor: HttpInterceptorFn = (request, next) => {
  const authService = inject(AuthService);
  const authApi = inject(AuthHttpRepository);
  const pathname = new URL(request.url, window.location.origin).pathname;

  return next(request).pipe(
    catchError((error: unknown) => {
      const body = error instanceof HttpErrorResponse ? error.error as Partial<ApiError> : null;
      if (
        !(error instanceof HttpErrorResponse) ||
        error.status !== 401 ||
        body?.code !== 'UNAUTHORIZED' ||
        publicAuthEndpoints.has(pathname)
      ) {
        return throwError(() => error);
      }

      if (!refreshInFlight$) {
        refreshInFlight$ = authApi.refresh().pipe(
          catchError((refreshError: unknown) => {
            authService.handleRefreshFailure(refreshError);
            return throwError(() => refreshError);
          }),
          finalize(() => {
            refreshInFlight$ = null;
          }),
          shareReplay({ bufferSize: 1, refCount: false }),
        );
      }

      return refreshInFlight$.pipe(switchMap(() => next(request)));
    }),
  );
};
