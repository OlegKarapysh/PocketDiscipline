import { TestBed } from '@angular/core/testing';
import { OverlayContainer } from '@angular/cdk/overlay';
import { MatSnackBar } from '@angular/material/snack-bar';
import { Subject } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SnackBarService } from './snack-bar.service';

const TOAST_WIDTH = 300;
const TOAST_HEIGHT = 48;

class FakeSnackBarRef {
  readonly opened = new Subject<void>();
  readonly dismiss = vi.fn();
  afterOpened = () => this.opened.asObservable();
  readonly acted = new Subject<void>();
  onAction = () => this.acted.asObservable();
}

describe('SnackBarService', () => {
  let service: SnackBarService;
  let matSnackBarMock: { open: ReturnType<typeof vi.fn> };
  let refs: FakeSnackBarRef[];
  let overlay: HTMLElement;

  // Stands in for the container Material renders into the overlay when a toast opens.
  const renderToast = () => {
    const container = document.createElement('div');
    container.className = 'mat-mdc-snack-bar-container';
    container.setPointerCapture = vi.fn();
    const surface = document.createElement('div');
    surface.className = 'mat-mdc-snackbar-surface';
    surface.getBoundingClientRect = () => new DOMRect(0, 0, TOAST_WIDTH, TOAST_HEIGHT);
    container.append(surface);
    overlay.append(container);
    return { container, surface };
  };

  const openToast = (message = 'Goal added') => {
    service.show(message);
    const ref = refs.at(-1)!;
    const toast = renderToast();
    ref.opened.next();
    return { ref, ...toast };
  };

  const pointer = (target: HTMLElement, type: string, clientX: number, init: PointerEventInit = {}) => {
    target.dispatchEvent(
      new PointerEvent(type, { pointerId: 1, isPrimary: true, button: 0, clientX, bubbles: true, ...init }),
    );
  };

  const swipe = (target: HTMLElement, distance: number) => {
    pointer(target, 'pointerdown', 100);
    pointer(target, 'pointermove', 100 + distance / 2);
    pointer(target, 'pointermove', 100 + distance);
    pointer(target, 'pointerup', 100 + distance);
  };

  beforeEach(() => {
    refs = [];
    matSnackBarMock = {
      open: vi.fn(() => {
        const ref = new FakeSnackBarRef();
        refs.push(ref);
        return ref;
      }),
    };

    TestBed.configureTestingModule({
      providers: [SnackBarService, { provide: MatSnackBar, useValue: matSnackBarMock }],
    });

    service = TestBed.inject(SnackBarService);
    overlay = TestBed.inject(OverlayContainer).getContainerElement();
  });

  afterEach(() => {
    overlay.replaceChildren();
  });

  it('should open the snackbar with the Close action and the shared duration', () => {
    service.show('Goal added');

    expect(matSnackBarMock.open).toHaveBeenCalledWith('Goal added', 'Close', { duration: 3000 });
  });

  it('should keep a message that explains something open longer than a plain toast', () => {
    service.explain('No backup was made, because it could not be restored.');

    expect(matSnackBarMock.open).toHaveBeenCalledWith(
      'No backup was made, because it could not be restored.',
      'Close',
      { duration: 15_000 },
    );
  });

  it('should surface the message of an Error', () => {
    service.error(new Error('A goal with this title already exists.'));

    expect(matSnackBarMock.open).toHaveBeenCalledWith('A goal with this title already exists.', 'Close', {
      duration: 3000,
    });
  });

  it('should fall back to a generic message for a non-Error', () => {
    service.error('something went wrong');

    expect(matSnackBarMock.open).toHaveBeenCalledWith('Unknown error occurred', 'Close', {
      duration: 3000,
    });
  });

  it('should use a caller-supplied fallback for a non-Error', () => {
    service.error(undefined, 'Failed to load categories');

    expect(matSnackBarMock.open).toHaveBeenCalledWith('Failed to load categories', 'Close', {
      duration: 3000,
    });
  });

  it('should prefer the Error message over a caller-supplied fallback', () => {
    service.error(new Error('Delete failed'), 'Failed to delete');

    expect(matSnackBarMock.open).toHaveBeenCalledWith('Delete failed', 'Close', { duration: 3000 });
  });

  describe('offer', () => {
    it('should outlast a plain toast and emit when the action is tapped', () => {
      const tapped = vi.fn();
      service.offer('A new version is ready.', 'Reload').subscribe(tapped);

      expect(matSnackBarMock.open).toHaveBeenCalledWith('A new version is ready.', 'Reload', { duration: 15_000 });
      expect(tapped).not.toHaveBeenCalled();

      refs[0].acted.next();

      expect(tapped).toHaveBeenCalledTimes(1);
    });

    it('should let a swipe dismiss an offer', () => {
      service.offer('A new version is ready.', 'Reload').subscribe();
      const { surface } = renderToast();
      refs[0].opened.next();
      swipe(surface, TOAST_WIDTH / 2);
      expect(refs[0].dismiss).toHaveBeenCalled();
    });
  });

  describe('swipe to dismiss', () => {
    it.each([
      ['right', 1],
      ['left', -1],
    ])('should dismiss a toast swiped half its width to the %s, and send it off that side', (_side, direction) => {
      const { ref, surface } = openToast();

      swipe(surface, direction * TOAST_WIDTH * 0.5);

      expect(ref.dismiss).toHaveBeenCalled();
      expect(surface.style.transform).toBe(`translateX(${direction * TOAST_WIDTH}px)`);
      expect(surface.style.opacity).toBe('0');
    });

    it('should move and fade the toast with the finger', () => {
      const { surface } = openToast();

      pointer(surface, 'pointerdown', 100);
      pointer(surface, 'pointermove', 160);

      expect(surface.style.transform).toBe('translateX(60px)');
      expect(Number(surface.style.opacity)).toBeCloseTo(0.8);
    });

    it('should snap a short swipe back and keep the toast', () => {
      const { ref, surface } = openToast();

      swipe(surface, TOAST_WIDTH * 0.1);

      expect(ref.dismiss).not.toHaveBeenCalled();
      expect(surface.style.transform).toBe('');
      expect(surface.style.opacity).toBe('');
    });

    it('should stop following the finger once it is lifted', () => {
      const { surface } = openToast();
      swipe(surface, 30);

      pointer(surface, 'pointermove', 200);

      expect(surface.style.transform).toBe('');
    });

    it('should take the next touch for a tap again after a swipe that snapped back', () => {
      const { surface } = openToast();
      swipe(surface, 30);

      pointer(surface, 'pointerdown', 100);
      pointer(surface, 'pointermove', 103);

      expect(surface.style.transform).toBe('');
    });

    it.each([
      ['a second finger', { isPrimary: false }],
      ['the right mouse button', { button: 2 }],
    ])('should ignore a swipe with %s', (_case, init) => {
      const { ref, surface } = openToast();

      pointer(surface, 'pointerdown', 100, init);
      pointer(surface, 'pointermove', 300, init);
      pointer(surface, 'pointerup', 300, init);

      expect(surface.style.transform).toBe('');
      expect(ref.dismiss).not.toHaveBeenCalled();
    });

    it('should leave a tap alone so the Close button still gets it', () => {
      const { ref, container, surface } = openToast();

      swipe(surface, 3);

      expect(ref.dismiss).not.toHaveBeenCalled();
      expect(container.setPointerCapture).not.toHaveBeenCalled();
    });

    it('should capture the pointer once the press becomes a swipe, so it can leave the toast', () => {
      const { container, surface } = openToast();

      pointer(surface, 'pointerdown', 100);
      pointer(surface, 'pointermove', 130);

      expect(container.setPointerCapture).toHaveBeenCalledWith(1);
    });

    it('should snap back when the browser cancels the gesture', () => {
      const { ref, surface } = openToast();

      pointer(surface, 'pointerdown', 100);
      pointer(surface, 'pointermove', 100 + TOAST_WIDTH * 0.5);
      pointer(surface, 'pointercancel', 100 + TOAST_WIDTH * 0.5);

      expect(ref.dismiss).not.toHaveBeenCalled();
      expect(surface.style.transform).toBe('');
    });
  });
});
