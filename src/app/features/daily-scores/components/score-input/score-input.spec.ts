import type { ComponentFixture } from '@angular/core/testing';
import { TestBed } from '@angular/core/testing';
import { beforeEach, describe, expect, it } from 'vitest';
import { ScoreInput } from './score-input';

describe('ScoreInput', () => {
  let fixture: ComponentFixture<ScoreInput>;
  let submitted: number[];

  const element = () => fixture.nativeElement as HTMLElement;
  const scoreButtons = () => Array.from(element().querySelectorAll<HTMLButtonElement>('button.score-btn'));
  const pressedScores = () =>
    scoreButtons()
      .filter((button) => button.getAttribute('aria-pressed') === 'true')
      .map((button) => button.textContent.trim());
  const saveButton = () => element().querySelector<HTMLButtonElement>('button.submit-button');
  const choose = async (score: number) => {
    scoreButtons()[score - 1].click();
    await fixture.whenStable();
  };

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [ScoreInput],
    }).compileComponents();

    fixture = TestBed.createComponent(ScoreInput);
    submitted = [];
    fixture.componentInstance.scoreSubmitted.subscribe((score) => submitted.push(score));
    await fixture.whenStable();
  });

  it('should offer the scores from 1 to 10, with nothing to save until one is chosen', () => {
    expect(scoreButtons().map((button) => button.textContent.trim())).toEqual([
      '1',
      '2',
      '3',
      '4',
      '5',
      '6',
      '7',
      '8',
      '9',
      '10',
    ]);
    expect(pressedScores()).toEqual([]);
    expect(element().querySelector('.feedback-banner')).toBeNull();
    expect(saveButton()).toBeNull();
  });

  it.each([
    [1, 'Low discipline'],
    [3, 'Low discipline'],
    [4, 'Moderate discipline'],
    [6, 'Moderate discipline'],
    [7, 'Good discipline'],
    [8, 'Good discipline'],
    [9, 'Exceptional discipline'],
    [10, 'Exceptional discipline'],
  ])('should call a score of %i "%s"', async (score, label) => {
    await choose(score);

    expect(pressedScores()).toEqual([String(score)]);
    expect(element().querySelector('.feedback-score')?.textContent).toBe(`${score} / 10`);
    expect(element().querySelector('.feedback-title')?.textContent).toBe(label);
  });

  it('should emit the last chosen score only once it is saved', async () => {
    await choose(4);
    await choose(10);
    expect(submitted).toEqual([]);

    saveButton()!.click();

    expect(submitted).toEqual([10]);
  });

  it('should start from the score it is given', async () => {
    fixture.componentRef.setInput('selectedScore', 5);
    await fixture.whenStable();

    expect(pressedScores()).toEqual(['5']);
  });

  it('should only show the score once it is set for today', async () => {
    fixture.componentRef.setInput('readonly', true);
    fixture.componentRef.setInput('selectedScore', 10);
    await fixture.whenStable();

    expect(element().querySelector('.readonly-score-num')?.textContent).toBe('10');
    expect(element().querySelector('.readonly-tier-label')?.textContent).toBe('Exceptional discipline');
    expect(element().querySelector('button')).toBeNull();
  });
});
