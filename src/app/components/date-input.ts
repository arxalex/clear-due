import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  input,
  output,
  signal,
} from '@angular/core';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { MatIconModule } from '@angular/material/icon';
import { I18n } from '../services/i18n';

@Component({
  selector: 'app-date-input',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [MatIconModule, ReactiveFormsModule],
  templateUrl: './date-input.html',
  styleUrl: './date-input.scss',
})
export class DateInput {
  protected readonly i18n = inject(I18n);

  readonly inputId = input.required<string>();
  readonly control = input.required<FormControl<string>>();
  readonly placeholder = input<string>('YYYY-MM-DD');
  readonly userEdited = output<void>();

  private readonly rawValue = signal<string>('');

  readonly formattedValue = computed(() => {
    const val = this.rawValue().trim();
    if (!val || !/^\d{4}-\d{2}-\d{2}$/.test(val)) return val;
    return this.i18n.formatFullDate(val);
  });

  constructor() {
    effect((onCleanup) => {
      const ctrl = this.control();
      this.rawValue.set(ctrl.value ?? '');
      const sub = ctrl.valueChanges.subscribe((next) => {
        this.rawValue.set(next ?? '');
      });
      onCleanup(() => sub.unsubscribe());
    });
  }

  onUserInput(): void {
    this.rawValue.set(this.control().value ?? '');
    this.userEdited.emit();
  }

  openNativePicker(event: Event): void {
    const el = event.currentTarget as (HTMLInputElement & { showPicker?: () => void }) | null;
    if (el && typeof el.showPicker === 'function') {
      try {
        el.showPicker();
      } catch {
        // Native browser focus/tap handles picker when showPicker is not allowed
      }
    }
  }
}
