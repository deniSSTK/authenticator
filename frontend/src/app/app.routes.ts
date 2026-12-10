import { Routes } from '@angular/router';
import { authGuard } from './core/guards/auth.guard';
import { guestGuard } from './core/guards/guest.guard';
import { LoginComponent } from './features/auth/login.component';
import { RegisterComponent } from './features/auth/register.component';
import { VaultComponent } from './features/vault/vault.component';

export const routes: Routes = [
  { path: 'login', component: LoginComponent, canActivate: [guestGuard] },
  { path: 'register', component: RegisterComponent, canActivate: [guestGuard] },
  { path: 'vault', component: VaultComponent, canActivate: [authGuard] },
  { path: '', pathMatch: 'full', redirectTo: 'vault' },
  { path: '**', redirectTo: 'vault' },
];
