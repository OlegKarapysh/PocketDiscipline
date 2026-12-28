import { Component, signal } from '@angular/core';
import type { ComponentFixture } from '@angular/core/testing';
import { TestBed } from '@angular/core/testing';
import { beforeEach, describe, expect, it } from 'vitest';
import { ProgressRing } from './progress-ring';

@Component({
  selector: 'app-ring-host',
  imports: [ProgressRing],
  template: '<app-progress-ring [value]="value()" [diameter]="120">3/5</app-progress-ring>',
})
class RingHost {
  readonly value = signal(60);
}

describe('ProgressRing', () => {
  let fixture: ComponentFixture<RingHost>;

  const ring = () => (fixture.nativeElement as HTMLElement).querySelector<HTMLElement>('app-progress-ring')!;
  const drawnShare = () => {
    const { strokeDasharray, strokeDashoffset } = ring().querySelector<SVGCircleElement>(
      '.mdc-circular-progress__determinate-circle',
    )!.style;
    return 1 - parseFloat(strokeDashoffset) / parseFloat(strokeDasharray);
  };

  beforeEach(async () => {
    fixture = TestBed.createComponent(RingHost);
    await fixture.whenStable();
  });

  it('should draw as much of the ring as the value says', async () => {
    expect(drawnShare()).toBeCloseTo(0.6);

    fixture.componentInstance.value.set(25);
    await fixture.whenStable();

    expect(drawnShare()).toBeCloseTo(0.25);
  });

  it('should leave the reading out to the text in its middle', () => {
    expect(ring().textContent.trim()).toBe('3/5');
    expect(ring().querySelector('[role="progressbar"]')?.getAttribute('aria-hidden')).toBe('true');
  });

  it('should be as large as asked', () => {
    expect([ring().style.width, ring().style.height]).toEqual(['120px', '120px']);
  });
});
