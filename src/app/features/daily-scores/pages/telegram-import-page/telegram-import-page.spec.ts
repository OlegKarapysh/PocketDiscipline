import type { ComponentFixture } from '@angular/core/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { TelegramImportPreview } from '../../models/telegram-import-preview.model';
import { SnackBarService } from '../../../../shared/services/snack-bar.service';
import { TelegramScoresImportService } from '../../services/telegram-scores-import.service';
import { TelegramScoresParserService } from '../../services/telegram-scores-parser.service';
import { TelegramImportPage } from './telegram-import-page';

describe('TelegramImportPage', () => {
  let fixture: ComponentFixture<TelegramImportPage>;
  let importServiceMock: {
    preview: ReturnType<typeof vi.fn>;
    import: ReturnType<typeof vi.fn>;
  };
  let snackBarMock: {
    show: ReturnType<typeof vi.fn>;
    error: ReturnType<typeof vi.fn>;
  };
  let router: Router;

  const previewOf = (overrides: Partial<TelegramImportPreview> = {}): TelegramImportPreview => ({
    totalScores: 3,
    newScores: 2,
    replacedScores: 1,
    highScores: 2,
    averageScore: 9,
    resultingStreak: 2,
    startDate: new Date(2026, 8, 1).getTime(),
    endDate: new Date(2026, 8, 3).getTime(),
    duplicateDates: 0,
    skippedMessages: ['2026-09-04: "note"'],
    ...overrides,
  });
  const EXPORT = JSON.stringify({
    messages: [{ id: 1, type: 'message', date: '2026-09-01T22:00:00', text: '9/10' }],
  });

  const element = () => fixture.nativeElement as HTMLElement;
  const texts = (selector: string) =>
    Array.from(element().querySelectorAll(selector), (match) => match.textContent.replace(/\s+/g, ' ').trim());
  const importButton = () => element().querySelector<HTMLButtonElement>('.import-button')!;

  beforeEach(async () => {
    importServiceMock = {
      preview: vi.fn().mockResolvedValue(previewOf()),
      import: vi.fn().mockResolvedValue({
        imported: 3,
        replaced: 1,
        skipped: 1,
        resultingStreak: 2,
      }),
    };

    snackBarMock = {
      show: vi.fn(),
      error: vi.fn(),
    };

    await TestBed.configureTestingModule({
      imports: [TelegramImportPage],
      providers: [
        provideRouter([]),
        TelegramScoresParserService,
        { provide: TelegramScoresImportService, useValue: importServiceMock },
        { provide: SnackBarService, useValue: snackBarMock },
      ],
    }).compileComponents();

    router = TestBed.inject(Router);
    vi.spyOn(router, 'navigate').mockResolvedValue(true);

    fixture = TestBed.createComponent(TelegramImportPage);
    fixture.detectChanges();
    await fixture.whenStable();
  });

  async function selectFile(name: string, content: string, size?: number): Promise<void> {
    const input = element().querySelector<HTMLInputElement>('input[type="file"]')!;
    const file = new File([content], name, { type: 'application/json' });
    if (size !== undefined) Object.defineProperty(file, 'size', { value: size });
    Object.defineProperty(input, 'files', { value: [file], configurable: true });
    input.dispatchEvent(new Event('change'));
    await fixture.whenStable();
    fixture.detectChanges();
  }

  it.each([
    ['is not a json file', 'scores.csv', 'some,csv,data', undefined, 'Please select a JSON file (.json).'],
    [
      'exceeds 25 MB',
      'huge.json',
      EXPORT,
      25 * 1024 * 1024 + 1,
      'The selected file is too large (maximum allowed size is 25 MB).',
    ],
    [
      'is not a valid Telegram export',
      'bad.json',
      '{"invalid": true}',
      undefined,
      'This is not a Telegram chat export.',
    ],
  ])('shows an error alert when the selected file %s', async (_case, name, content, size, message) => {
    await selectFile(name, content, size);

    expect(element().querySelector('[role="alert"]')?.textContent).toContain(message);
    expect(importButton()).toBeNull();
  });

  it('reads a file of exactly 25 MB', async () => {
    await selectFile('result.json', EXPORT, 25 * 1024 * 1024);

    expect(element().querySelector('[role="alert"]')).toBeNull();
    expect(importButton().disabled).toBe(false);
  });

  it('replaces the previous file, its preview and its error when another file is picked', async () => {
    await selectFile('result.json', EXPORT);

    await selectFile('scores.csv', 'some,csv,data');
    expect(texts('.file-name')).toEqual(['scores.csv']);
    expect(importButton()).toBeNull();

    await selectFile('other.json', EXPORT);
    expect(texts('.file-name')).toEqual(['other.json']);
    expect(element().querySelector('[role="alert"]')).toBeNull();
    expect(importButton().disabled).toBe(false);
  });

  it('sums up what an import would write, replace and skip', async () => {
    importServiceMock.preview.mockResolvedValue(
      previewOf({
        totalScores: 1200,
        newScores: 1198,
        replacedScores: 2,
        highScores: 5,
        averageScore: 7.4,
        startDate: new Date(2026, 6, 1).getTime(),
        endDate: new Date(2026, 7, 31).getTime(),
        duplicateDates: 3,
        skippedMessages: ['2026-09-04: "note"', '2026-09-05: "note"'],
      }),
    );

    await selectFile('result.json', EXPORT);

    expect(texts('.stat-value')).toEqual(['1,200', '2', '7.4']);
    const cards = texts('app-stat-card').join(' | ');
    expect(cards).toContain('1,198 new · 2 replaced');
    expect(cards).toContain('5 high scores (9–10)');
    expect(cards).toContain('1,200 days');
    expect(texts('.period')).toEqual(['1 Jul 2026 – 31 Aug 2026']);
    expect(texts('.note')).toEqual([
      '3 earlier messages on the same day replaced by the latest score',
      '2 messages skipped (not in 1/10–10/10 format)',
    ]);
    expect(texts('.skipped-item')).toEqual(['2026-09-04: "note"', '2026-09-05: "note"']);
    expect(texts('.totals')).toEqual(['1,198 new scores · 2 replacing existing · 2 skipped']);
  });

  it('sums up a single new score without notes about replaced or skipped messages', async () => {
    importServiceMock.preview.mockResolvedValue(
      previewOf({ totalScores: 1, newScores: 1, replacedScores: 0, highScores: 1, skippedMessages: [] }),
    );

    await selectFile('result.json', EXPORT);

    const cards = texts('app-stat-card').join(' | ');
    expect(cards).toContain('1 new day');
    expect(cards).toContain('1 high score (9–10)');
    expect(texts('.note')).toEqual([]);
    expect(texts('.totals')).toEqual(['1 new score']);
    expect(element().querySelector('.skipped-section')).toBeNull();
  });

  it('imports the read scores on confirm and opens the daily scores', async () => {
    await selectFile('result.json', EXPORT);

    importButton().click();
    await fixture.whenStable();

    expect(importServiceMock.import).toHaveBeenCalledWith(
      expect.objectContaining({ scores: [expect.objectContaining({ date: '2026-09-01', score: 9 })] }),
    );
    expect(snackBarMock.show).toHaveBeenCalledWith('Imported 3 scores · 1 replaced · 1 skipped · High-score streak: 2');
    expect(router.navigate).toHaveBeenCalledWith(['/daily-scores']);
  });

  it('leaves replaced and skipped out of the message when there were none', async () => {
    importServiceMock.import.mockResolvedValue({ imported: 1, replaced: 0, skipped: 0, resultingStreak: 1 });
    await selectFile('result.json', EXPORT);

    importButton().click();
    await fixture.whenStable();

    expect(snackBarMock.show).toHaveBeenCalledWith('Imported 1 score · High-score streak: 1');
  });

  it('cannot start a second import while one is running', async () => {
    importServiceMock.import.mockReturnValue(new Promise(() => undefined));
    await selectFile('result.json', EXPORT);

    importButton().click();
    fixture.detectChanges();

    expect(importButton().disabled).toBe(true);
    expect(importButton().textContent).toContain('Importing…');
    importButton().click();
    expect(importServiceMock.import).toHaveBeenCalledTimes(1);
  });

  it('shows an error snackbar and stays on the preview when the import fails', async () => {
    const failure = new Error('Storage failed');
    importServiceMock.import.mockRejectedValueOnce(failure);

    await selectFile('result.json', EXPORT);

    importButton().click();
    await fixture.whenStable();
    fixture.detectChanges();

    expect(snackBarMock.error).toHaveBeenCalledWith(failure, 'The import failed. Nothing was written.');
    expect(snackBarMock.show).not.toHaveBeenCalled();
    expect(router.navigate).not.toHaveBeenCalled();
    expect(importButton().disabled).toBe(false);
  });

  it('renders capped skipped messages and an overflow note when skipped count exceeds 100', async () => {
    importServiceMock.preview.mockResolvedValue(
      previewOf({ skippedMessages: Array.from({ length: 105 }, (_, i) => `2026-09-01: "skipped ${i + 1}"`) }),
    );

    await selectFile('result.json', EXPORT);

    expect(texts('.skipped-overflow')).toEqual(['… and 5 more skipped messages']);
    expect(texts('.skipped-item')).toHaveLength(100);
  });
});
