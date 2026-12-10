import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { computed, inject, Injectable, signal } from '@angular/core';
import { Router } from '@angular/router';
import { catchError, finalize, map, Observable, of, tap, throwError } from 'rxjs';
import { ApiError, ApiSuccess, AuthSession, AuthUser, Credentials } from '../models/api.models';

@Injectable({ providedIn: 'root' })
export class AuthService {
  private readonly http = inject(HttpClient);
  private readonly router = inject(Router);
  private readonly userState = signal<AuthUser | null>(null);
  private readonly authenticatedState = signal(false);
  private readonly initializedState = signal(false);

  readonly currentUser = this.userState.asReadonly();
  readonly isAuthenticated = computed(() => this.authenticatedState());
  readonly isInitialized = this.initializedState.asReadonly();
  readonly logoutFailed = signal(false);

  checkSession(): Observable<void> {
    return this.http.get<ApiSuccess<null>>('/v1/auth/me').pipe(
      tap(() => this.authenticatedState.set(true)),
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
    return this.authenticate('/v1/auth/register', credentials, returnUrl);
  }

  login(credentials: Credentials, returnUrl?: string): Observable<AuthSession> {
    return this.authenticate('/v1/auth/login', credentials, returnUrl);
  }

  refresh(): Observable<void> {
    return this.http.post<ApiSuccess<null>>('/v1/auth/refresh', null).pipe(map(() => undefined));
  }

  logout(): Observable<void> {
    this.logoutFailed.set(false);
    return this.http.post<ApiSuccess<null>>('/v1/auth/logout', null).pipe(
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

  private authenticate(
    endpoint: string,
    credentials: Credentials,
    returnUrl?: string,
  ): Observable<AuthSession> {
    return this.http.post<ApiSuccess<AuthSession>>(endpoint, credentials).pipe(
      map((response) => response.data),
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
