import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { MatIconModule } from '@angular/material/icon';
import { I18n } from '../services/i18n';
import { PwaManager } from '../services/pwa-manager';

@Component({
  selector: 'app-pwa-install-modal',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [MatIconModule],
  templateUrl: './pwa-install-modal.html',
  styleUrl: './pwa-install-modal.scss',
})
export class PwaInstallModal {
  protected readonly pwa = inject(PwaManager);
  protected readonly i18n = inject(I18n);
}
