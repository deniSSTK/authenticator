import { HttpInterceptorFn } from '@angular/common/http';

export const credentialsInterceptor: HttpInterceptorFn = (request, next) => {
  if (!new URL(request.url, window.location.origin).pathname.startsWith('/v1/')) {
    return next(request);
  }

  const headers = request.body === null
    ? request.headers
    : request.headers.set('Content-Type', 'application/json');

  return next(request.clone({ headers, withCredentials: true }));
};
