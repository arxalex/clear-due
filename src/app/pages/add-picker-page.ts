import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { MatIconModule } from '@angular/material/icon';
import { RouterLink } from '@angular/router';
import { CreditType } from '../models/credit';
import { I18n } from '../services/i18n';

@Component({
  selector: 'app-add-picker-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [MatIconModule, RouterLink],
  templateUrl: './add-picker-page.html',
  styleUrl: './add-picker-page.scss',
})
export class AddPickerPage {
  protected readonly i18n = inject(I18n);

  readonly options: { route: string; icon: string; type: CreditType }[] = [
    { route: '/add/credit-card', icon: 'credit_card', type: 'credit_card' },
    { route: '/add/split', icon: 'view_week', type: 'pay_in_4' },
    { route: '/add/installment', icon: 'payments', type: 'installment' },
    { route: '/add/mortgage', icon: 'home', type: 'mortgage' },
  ];
}
