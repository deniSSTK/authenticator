import { Uuid } from '../../../../shared/api/api.dto';

export type CredentialsDto = { email: string; password: string };

export type AuthUserDto = { id: Uuid; email: string };

export type AuthSessionDto = { user: AuthUserDto };
