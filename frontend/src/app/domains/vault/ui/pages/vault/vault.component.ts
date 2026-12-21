import { Component, inject } from '@angular/core';
import { AuthService } from '../../../../auth/service/auth.service';

@Component({
  selector: 'app-vault',
  template: `
    <main class="vault-page">
      <section class="vault-page__card">
        <div>
          <p class="vault-page__eyebrow">AUTHENTICATOR</p>
          <h1>Your vault</h1>
          <p class="vault-page__subtitle">Your secure vault is ready.</p>
        </div>
        <button type="button" (click)="logout()">Log out</button>
      </section>
    </main>
  `,
  styleUrl: './vault.component.scss',
})
export class VaultComponent {
  private readonly authService = inject(AuthService);

  logout(): void {
    this.authService.logout().subscribe({
      error: (error: unknown) => console.error('Logout request failed', error),
    });
  }
}
