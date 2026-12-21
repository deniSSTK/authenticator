import { HttpErrorResponse, HttpInterceptorFn, HttpResponse } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { delay, mergeMap, of, throwError, timer } from 'rxjs';
import { ApiError } from '../../../../shared/api/api.dto';
import { AuthUserDto, CredentialsDto } from '../http/auth.dto';

type MockUser = AuthUserDto & { password: string };

@Injectable({ providedIn: 'root' })
export class MockAuthState {
  readonly users: MockUser[] = [
    { id: '98b89a5c-b2b9-4df7-8fd1-cf3c7b28603b', email: 'demo@authenticator.dev', password: 'Password123!' },
  ];
  hasValidAccessToken = false;
  hasValidRefreshToken = false;
  activeUser: AuthUserDto | null = null;
}

export const mockAuthInterceptor: HttpInterceptorFn = (request, next) => {
  const pathname = new URL(request.url, window.location.origin).pathname;
  if (!pathname.startsWith('/v1/auth/')) {
    return next(request);
  }

  const state = inject(MockAuthState);
  const respond = (body: unknown, status = 200) =>
    of(new HttpResponse({ body, status })).pipe(delay(300));
  const reject = (body: ApiError, status: number) =>
    timer(300).pipe(mergeMap(() =>
      throwError(() => new HttpErrorResponse({ error: body, status, statusText: body.code })),
    ));

  if (request.method === 'POST' && pathname === '/v1/auth/register') {
    const credentials = request.body as Partial<CredentialsDto> | null;
    if (
      !credentials ||
      !isValidEmail(credentials.email) ||
      typeof credentials.password !== 'string' ||
      !credentials.password.trim()
    ) {
      return reject({ success: false, code: 'BAD_REQUEST' }, 400);
    }
    const email = credentials.email.trim().toLowerCase();
    if (state.users.some((user) => user.email === email)) {
      return reject({ success: false, code: 'ALREADY_EXISTS', target: 'EMAIL' }, 409);
    }
    const user: MockUser = { id: crypto.randomUUID(), email, password: credentials.password };
    state.users.push(user);
    state.activeUser = { id: user.id, email: user.email };
    state.hasValidAccessToken = true;
    state.hasValidRefreshToken = true;
    return respond({ success: true, data: { user: state.activeUser } }, 201);
  }

  if (request.method === 'POST' && pathname === '/v1/auth/login') {
    const credentials = request.body as Partial<CredentialsDto> | null;
    const email = typeof credentials?.email === 'string' ? credentials.email.trim().toLowerCase() : '';
    const password = typeof credentials?.password === 'string' ? credentials.password : '';
    const user = state.users.find((candidate) =>
      candidate.email === email && candidate.password === password);
    if (!user) {
      return reject({ success: false, code: 'UNAUTHORIZED', target: 'CREDENTIALS' }, 401);
    }
    state.activeUser = { id: user.id, email: user.email };
    state.hasValidAccessToken = true;
    state.hasValidRefreshToken = true;
    return respond({ success: true, data: { user: state.activeUser } });
  }

  if (request.method === 'GET' && pathname === '/v1/auth/me') {
    return state.hasValidAccessToken
      ? respond({ success: true, data: null })
      : reject({ success: false, code: 'UNAUTHORIZED', target: 'ACCESS_TOKEN' }, 401);
  }

  if (request.method === 'POST' && pathname === '/v1/auth/refresh') {
    if (!state.hasValidRefreshToken) {
      return reject({ success: false, code: 'UNAUTHORIZED', target: 'REFRESH_TOKEN' }, 401);
    }
    state.hasValidAccessToken = true;
    return respond({ success: true, data: null });
  }

  if (request.method === 'POST' && pathname === '/v1/auth/logout') {
    state.hasValidAccessToken = false;
    state.hasValidRefreshToken = false;
    state.activeUser = null;
    return respond({ success: true, data: null });
  }

  return next(request);
};

function isValidEmail(email: unknown): email is string {
  return typeof email === 'string' && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());
}
