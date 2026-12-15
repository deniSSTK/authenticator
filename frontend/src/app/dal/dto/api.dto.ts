type Uuid = string;
type UtcTimestamp = string;

type ApiSuccess<T> = { success: true; data: T };

type ApiErrorCode =
  | 'BAD_REQUEST'
  | 'UNAUTHORIZED'
  | 'FORBIDDEN'
  | 'NOT_FOUND'
  | 'ALREADY_EXISTS'
  | 'ALREADY_CONSUMED'
  | 'EXPIRED'
  | 'INTERNAL_ERROR';

type ApiErrorTarget =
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

type ApiError = {
  success: false;
  code: ApiErrorCode;
  target?: ApiErrorTarget;
};

type ApiResponse<T> = ApiSuccess<T> | ApiError;

type CredentialsDto = { email: string; password: string };

type AuthUserDto = { id: Uuid; email: string };

type AuthSessionDto = { user: AuthUserDto };

export type {
  Uuid,
  UtcTimestamp,
  ApiSuccess,
  ApiErrorCode,
  ApiErrorTarget,
  ApiError,
  ApiResponse,
  CredentialsDto,
  AuthUserDto,
  AuthSessionDto,
};
