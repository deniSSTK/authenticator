import { HttpErrorResponse } from '@angular/common/http';
import { Component, inject, signal } from '@angular/core';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { AuthService } from '../../core/services/auth.service';
import { ApiError } from '../../core/models/api.models';

@Component({
  selector: 'app-login',
  imports: [ReactiveFormsModule, RouterLink],
  templateUrl: './login.component.html',
  styleUrl: './login.component.scss',
})
export class LoginComponent {
  private readonly authService = inject(AuthService);
  private readonly route = inject(ActivatedRoute);

  readonly pending = signal(false);
  readonly showPassword = signal(false);
  readonly errorMessage = signal('');
  readonly logoutFailed = this.authService.logoutFailed;
  readonly form = new FormGroup({
    email: new FormControl('', { nonNullable: true, validators: [Validators.required, Validators.email] }),
    password: new FormControl('', { nonNullable: true, validators: [Validators.required] }),
  });

  submit(): void {
    this.errorMessage.set('');
    this.form.markAllAsTouched();
    if (this.form.invalid || this.pending()) {
      return;
    }
    this.pending.set(true);
    this.authService.login(this.form.getRawValue(), this.route.snapshot.queryParamMap.get('returnUrl') ?? undefined)
      .subscribe({
        error: (error: unknown) => {
          this.errorMessage.set(this.messageFor(error));
          this.pending.set(false);
        },
        complete: () => this.pending.set(false),
      });
  }

  private messageFor(error: unknown): string {
    const body = error instanceof HttpErrorResponse ? error.error as Partial<ApiError> : null;
    if (body?.code === 'UNAUTHORIZED' && body.target === 'CREDENTIALS') {
      return 'Invalid email or password.';
    }
    if (body?.code === 'BAD_REQUEST') {
      return 'Please check your input and try again.';
    }
    return 'Unexpected server error. Please try again later.';
  }
}
