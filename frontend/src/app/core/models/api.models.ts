export type Uuid = string;
export type UtcTimestamp = string;

export type ApiSuccess<T> = { success: true; data: T };

export type ApiErrorCode =
  | 'BAD_REQUEST'
  | 'UNAUTHORIZED'
  | 'FORBIDDEN'
  | 'NOT_FOUND'
  | 'ALREADY_EXISTS'
  | 'ALREADY_CONSUMED'
  | 'EXPIRED'
  | 'INTERNAL_ERROR';

export type ApiErrorTarget =
  | 'EMAIL'
  | 'CREDENTIALS'
  | 'ACCESS_TOKEN'
  | 'REFRESH_TOKEN'
  | 'API_KEY'
  | 'ORIGIN'
  | 'APPLICATION'
  | 'ENROLLMENT'
  | 'CONNECT_SESSION'
  | 'TOTP_CODE';

export type ApiError = {
  success: false;
  code: ApiErrorCode;
  target?: ApiErrorTarget;
};

export type ApiResponse<T> = ApiSuccess<T> | ApiError;

export type Credentials = { email: string; password: string };

export type AuthUser = { id: Uuid; email: string };

export type AuthSession = { user: AuthUser };
