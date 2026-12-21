import { HttpClient } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { Observable } from 'rxjs';
import { ApiResponse } from '../../../../shared/api/api.dto';
import { AuthSessionDto, CredentialsDto } from './auth.dto';

@Injectable({ providedIn: 'root' })
export class AuthHttpRepository {
  private readonly http = inject(HttpClient);

  register(credentials: CredentialsDto): Observable<ApiResponse<AuthSessionDto>> {
    return this.http.post<ApiResponse<AuthSessionDto>>('/v1/auth/register', credentials);
  }

  login(credentials: CredentialsDto): Observable<ApiResponse<AuthSessionDto>> {
    return this.http.post<ApiResponse<AuthSessionDto>>('/v1/auth/login', credentials);
  }

  me(): Observable<ApiResponse<null>> {
    return this.http.get<ApiResponse<null>>('/v1/auth/me');
  }

  refresh(): Observable<ApiResponse<null>> {
    return this.http.post<ApiResponse<null>>('/v1/auth/refresh', null);
  }

  logout(): Observable<ApiResponse<null>> {
    return this.http.post<ApiResponse<null>>('/v1/auth/logout', null);
  }
}
