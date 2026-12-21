import { HttpErrorResponse } from '@angular/common/http';
import { computed, inject, Injectable, signal } from '@angular/core';
import { Router } from '@angular/router';
import { catchError, finalize, map, Observable, of, tap, throwError } from 'rxjs';
import { ApiError, ApiResponse } from '../../../shared/api/api.dto';
import { AuthSessionDto } from '../data/http/auth.dto';
import { AuthHttpRepository } from '../data/http/auth.http-repository';
import { AuthError, AuthSession, Credentials, User } from '../domain/auth.models';

@Injectable({ providedIn: 'root' })
export class AuthService {
  private readonly api = inject(AuthHttpRepository);
  private readonly router = inject(Router);
  private readonly userState = signal<User | null>(null);
  private readonly authenticatedState = signal(false);
  private readonly initializedState = signal(false);

  readonly currentUser = this.userState.asReadonly();
  readonly isAuthenticated = computed(() => this.authenticatedState());
  readonly isInitialized = this.initializedState.asReadonly();
  readonly logoutFailed = signal(false);

  checkSession(): Observable<void> {
    return this.api.me().pipe(
      tap((response) => {
        if (response.success) {
          this.authenticatedState.set(true);
        }
      }),
      map(() => undefined),
      catchError((error: unknown) => {
        if (error instanceof HttpErrorResponse && error.status === 401) {
          this.clearSession();
          return of(undefined);
        }
        return throwError(() => error);
      }),
      finalize(() => this.initializedState.set(true)),
    );
  }

  register(credentials: Credentials, returnUrl?: string): Observable<AuthSession> {
    return this.authenticate(this.api.register(credentials), returnUrl);
  }

  login(credentials: Credentials, returnUrl?: string): Observable<AuthSession> {
    return this.authenticate(this.api.login(credentials), returnUrl);
  }

  refresh(): Observable<void> {
    return this.api.refresh().pipe(map(() => undefined));
  }

  logout(): Observable<void> {
    this.logoutFailed.set(false);
    return this.api.logout().pipe(
      map(() => undefined),
      catchError((error: unknown) => {
        this.logoutFailed.set(true);
        return throwError(() => error);
      }),
      finalize(() => {
        this.clearSession();
        void this.router.navigateByUrl('/login');
      }),
    );
  }

  clearSession(): void {
    this.userState.set(null);
    this.authenticatedState.set(false);
  }

  handleRefreshFailure(error: unknown): void {
    const body = error instanceof HttpErrorResponse ? error.error as Partial<ApiError> : null;
    if (error instanceof HttpErrorResponse && error.status === 401 && body?.target === 'REFRESH_TOKEN') {
      this.clearSession();
      void this.router.navigate(['/login']);
    }
  }

  mapError(error: unknown): AuthError {
    if (error instanceof HttpErrorResponse) {
      const body = error.error as Partial<ApiError>;
      if (body.code) {
        return {
          code: body.code,
          target: body.target,
        };
      }
    }
    if (typeof error === 'object' && error !== null) {
      const body = error as Partial<ApiError>;
      if (body.code) {
        return {
          code: body.code,
          target: body.target,
        };
      }
    }
    return { code: 'INTERNAL_ERROR' };
  }

  private authenticate(
    response$: Observable<ApiResponse<AuthSessionDto>>,
    returnUrl?: string,
  ): Observable<AuthSession> {
    return response$.pipe(
      map((response) => {
        if (!response.success) {
          throw response;
        }
        return {
          user: {
            id: response.data.user.id,
            email: response.data.user.email,
          },
        };
      }),
      catchError((error: unknown) => throwError(() => this.mapError(error))),
      tap((session) => {
        this.logoutFailed.set(false);
        this.userState.set(session.user);
        this.authenticatedState.set(true);
        this.initializedState.set(true);
        void this.router.navigateByUrl(this.safeReturnUrl(returnUrl));
      }),
    );
  }

  private safeReturnUrl(returnUrl?: string): string {
    if (!returnUrl || !returnUrl.startsWith('/') || returnUrl.startsWith('//')) {
      return '/vault';
    }
    return returnUrl;
  }
}
