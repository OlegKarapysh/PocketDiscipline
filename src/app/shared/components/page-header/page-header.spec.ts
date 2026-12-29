import type { ComponentFixture } from '@angular/core/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { beforeEach, describe, expect, it } from 'vitest';
import { PageHeader } from './page-header';

describe('PageHeader', () => {
  let fixture: ComponentFixture<PageHeader>;
  const element = () => fixture.nativeElement as HTMLElement;

  beforeEach(() => {
    TestBed.configureTestingModule({ imports: [PageHeader], providers: [provideRouter([])] });
    fixture = TestBed.createComponent(PageHeader);
    fixture.componentRef.setInput('title', 'Import jar statement');
  });

  it('should show the title alone', () => {
    fixture.detectChanges();

    expect(element().querySelector('h1')?.textContent).toBe('Import jar statement');
    expect(element().querySelector('.eyebrow')).toBeNull();
  });

  it('should show an eyebrow without a link as plain text', () => {
    fixture.componentRef.setInput('eyebrow', 'Settings');
    fixture.detectChanges();

    expect(element().querySelector('.eyebrow')?.textContent).toContain('Settings');
    expect(element().querySelector('a')).toBeNull();
  });

  it('should lead back to the page the eyebrow names', () => {
    fixture.componentRef.setInput('eyebrow', 'Settings');
    fixture.componentRef.setInput('eyebrowLink', '/settings');
    fixture.detectChanges();

    const back = element().querySelector('a');
    expect(back?.getAttribute('href')).toBe('/settings');
    expect(back?.getAttribute('aria-label')).toBe('Back to Settings');
  });
});
