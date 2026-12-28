import type { ComponentFixture } from '@angular/core/testing';
import { TestBed } from '@angular/core/testing';
import { beforeEach, describe, expect, it } from 'vitest';
import { IconTile } from './icon-tile';

describe('IconTile', () => {
  let fixture: ComponentFixture<IconTile>;

  const render = async (inputs: { icon: string; fill?: string; label?: string }) => {
    for (const [name, value] of Object.entries(inputs)) {
      fixture.componentRef.setInput(name, value);
    }
    await fixture.whenStable();
    const host = fixture.nativeElement as HTMLElement;
    return { host, icon: host.querySelector('mat-icon')! };
  };

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [IconTile],
    }).compileComponents();

    fixture = TestBed.createComponent(IconTile);
  });

  it('should hide the icon from assistive technology when it has no label', async () => {
    const { icon } = await render({ icon: 'devices' });

    expect(icon.textContent.trim()).toBe('devices');
    expect(icon.getAttribute('aria-hidden')).toBe('true');
    expect(icon.hasAttribute('aria-label')).toBe(false);
  });

  it('should read out its label', async () => {
    const { icon } = await render({ icon: 'check_circle', label: 'Completed' });

    expect(icon.getAttribute('aria-hidden')).toBe('false');
    expect(icon.getAttribute('aria-label')).toBe('Completed');
  });

  it("should paint a category's own colour, and leave the fill to the tone without one", async () => {
    expect((await render({ icon: 'devices' })).host.style.backgroundColor).toBe('');
    expect((await render({ icon: 'devices', fill: '#3b82f6' })).host.style.backgroundColor).toBe('rgb(59, 130, 246)');
  });
});
