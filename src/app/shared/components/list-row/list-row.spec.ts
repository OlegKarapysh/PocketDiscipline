import type { ComponentFixture } from '@angular/core/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ListRow } from './list-row';

describe('ListRow', () => {
  let fixture: ComponentFixture<ListRow>;
  const element = () => fixture.nativeElement as HTMLElement;

  beforeEach(() => {
    TestBed.configureTestingModule({ imports: [ListRow], providers: [provideRouter([])] });
    fixture = TestBed.createComponent(ListRow);
    fixture.componentRef.setInput('icon', 'category');
    fixture.componentRef.setInput('label', 'Reward categories');
  });

  it('should be a link when it has a page to open', () => {
    fixture.componentRef.setInput('link', '/rewards/categories');
    fixture.detectChanges();

    expect(element().querySelector('a')?.getAttribute('href')).toBe('/rewards/categories');
    expect(element().querySelector('a')?.textContent).toContain('Reward categories');
    expect(element().querySelector('button')).toBeNull();
  });

  it('should be a button that emits action when it has none', () => {
    const action = vi.fn();
    fixture.componentInstance.action.subscribe(action);
    fixture.detectChanges();

    element().querySelector('button')!.click();

    expect(action).toHaveBeenCalledTimes(1);
    expect(element().querySelector('a')).toBeNull();
  });
});
