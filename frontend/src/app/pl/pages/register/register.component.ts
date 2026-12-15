import { Component, inject, signal } from '@angular/core';
import { AbstractControl, FormControl, FormGroup, ReactiveFormsModule, ValidationErrors, ValidatorFn, Validators } from '@angular/forms';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { AuthError } from '../../../bl/models/auth.models';
import { AuthService } from '../../../bl/services/auth.service';

const passwordsMatch: ValidatorFn = (control: AbstractControl): ValidationErrors | null => {
  const password = control.get('password')?.value;
  const confirmation = control.get('confirmPassword')?.value;
  return password === confirmation ? null : { passwordMismatch: true };
};

@Component({
  selector: 'app-register',
  imports: [ReactiveFormsModule, RouterLink],
  templateUrl: './register.component.html',
  styleUrl: './register.component.scss',
})
export class RegisterComponent {
  private readonly authService = inject(AuthService);
  private readonly route = inject(ActivatedRoute);

  readonly pending = signal(false);
  readonly showPassword = signal(false);
  readonly showConfirmation = signal(false);
  readonly errorMessage = signal('');
  readonly emailError = signal('');
  readonly form = new FormGroup({
    email: new FormControl('', { nonNullable: true, validators: [Validators.required, Validators.email] }),
    password: new FormControl('', { nonNullable: true, validators: [Validators.required, Validators.minLength(8)] }),
    confirmPassword: new FormControl('', { nonNullable: true, validators: [Validators.required] }),
  }, { validators: passwordsMatch });

  submit(): void {
    this.errorMessage.set('');
    this.emailError.set('');
    this.form.markAllAsTouched();
    if (this.form.invalid || this.pending()) {
      return;
    }
    const { email, password } = this.form.getRawValue();
    this.pending.set(true);
    this.authService.register(
      { email, password },
      this.route.snapshot.queryParamMap.get('returnUrl') ?? undefined,
    ).subscribe({
      error: (error: AuthError) => {
        this.mapError(error);
        this.pending.set(false);
      },
      complete: () => this.pending.set(false),
    });
  }

  private mapError(error: AuthError): void {
    if (error.code === 'ALREADY_EXISTS' && error.target === 'EMAIL') {
      this.emailError.set('An account with this email already exists.');
      return;
    }
    this.errorMessage.set(error.code === 'BAD_REQUEST'
      ? 'Please provide a valid email and password.'
      : 'Unexpected server error. Please try again later.');
  }
}
