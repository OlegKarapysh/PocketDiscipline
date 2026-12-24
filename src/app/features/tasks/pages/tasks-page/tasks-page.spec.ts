import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { MATERIAL_ANIMATIONS } from '@angular/material/core';
import { beforeEach, describe, expect, it } from 'vitest';
import { TasksPage } from './tasks-page';

describe('TasksPage', () => {
  let harness: RouterTestingHarness;

  const page = () => harness.routeNativeElement!;
  const openTab = async (label: string) => {
    Array.from(page().querySelectorAll<HTMLElement>('[role="tab"]'))
      .find((tab) => tab.textContent.includes(label))!
      .click();
    await harness.fixture.whenStable();
  };

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [TasksPage],
      providers: [
        provideRouter([{ path: 'tasks', component: TasksPage }]),
        // A tab switch otherwise waits for a CSS transition, which jsdom never runs.
        { provide: MATERIAL_ANIMATIONS, useValue: { animationsDisabled: true } },
      ],
    }).compileComponents();

    harness = await RouterTestingHarness.create('/tasks');
    await harness.fixture.whenStable();
  });

  it('should open on the daily tasks', () => {
    expect(page().querySelector('app-daily-task-list')).not.toBeNull();
    expect(page().querySelector('app-task-list')).toBeNull();
  });

  it('should show the one-off tasks on their own tab', async () => {
    await openTab('One-off');

    expect(page().querySelector('app-task-list')).not.toBeNull();
    expect(page().querySelector('app-daily-task-list')).toBeNull();
  });

  it('should go to the daily task form when "New task" asks for it from the other tab', async () => {
    await openTab('One-off');

    await harness.navigateByUrl('/tasks?new=1');
    await harness.fixture.whenStable();

    expect(page().querySelector('app-task-list')).toBeNull();
    expect(page().querySelector('app-daily-task-form')).not.toBeNull();
  });

  it('should have one heading, "Tasks"', () => {
    expect(Array.from(page().querySelectorAll('h1'), (heading) => heading.textContent.trim())).toEqual(['Tasks']);
  });
});
