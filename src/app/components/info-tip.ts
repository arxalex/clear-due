import { ChangeDetectionStrategy, Component, ElementRef, inject, input, signal } from '@angular/core';
import { MatIconModule } from '@angular/material/icon';

@Component({
  selector: 'app-info-tip',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [MatIconModule],
  host: {
    class: 'relative inline-flex items-center align-middle',
    '(document:click)': 'onDocumentClick($event)',
  },
  templateUrl: './info-tip.html',
  styleUrl: './info-tip.scss',
})
export class InfoTip {
  private readonly hostEl = inject(ElementRef<HTMLElement>);

  readonly text = input.required<string>();
  readonly align = input<'left' | 'right'>('left');
  readonly open = signal(false);

  toggle(event: Event): void {
    event.stopPropagation();
    this.open.update((v) => !v);
  }

  onDocumentClick(event: Event): void {
    if (!this.open()) return;
    const target = event.target as Node | null;
    if (target && !this.hostEl.nativeElement.contains(target)) {
      this.open.set(false);
    }
  }
}
