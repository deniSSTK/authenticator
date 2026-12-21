import { ApiErrorCode, ApiErrorTarget } from '../../../shared/api/api.dto';

export type User = {
  id: string;
  email: string;
};

export type Credentials = {
  email: string;
  password: string;
};

export type AuthSession = {
  user: User;
};

export type AuthError = {
  code: ApiErrorCode;
  target?: ApiErrorTarget;
};
