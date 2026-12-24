import { TestBed } from '@angular/core/testing';
import { beforeEach, describe, expect, it } from 'vitest';
import { TelegramScoresParserService } from './telegram-scores-parser.service';
import { toDateKey } from '../../../core/dates/date-key';

describe('TelegramScoresParserService', () => {
  let parser: TelegramScoresParserService;

  beforeEach(() => {
    parser = TestBed.inject(TelegramScoresParserService);
  });

  const exportOf = (messages: object[]) =>
    JSON.stringify({
      name: 'Daily Scores',
      type: 'personal_chat',
      id: 1,
      messages,
    });

  it('rejects text that is not a Telegram JSON export', () => {
    expect(() => parser.parse('')).toThrow('This is not a Telegram chat export.');
    expect(() => parser.parse('not json')).toThrow('This is not a Telegram chat export.');
    expect(() => parser.parse(JSON.stringify({ name: 'Other' }))).toThrow('This is not a Telegram chat export.');
    expect(() => parser.parse(JSON.stringify({ messages: ['bad'] }))).toThrow('This is not a Telegram chat export.');
  });

  it('rejects an export that contains no 1/10–10/10 score messages', () => {
    const json = exportOf([
      { id: 1, type: 'service', date: '2026-09-01T10:00:00', text: '' },
      { id: 2, type: 'message', date: '2026-09-01T22:00:00', text: 'Hello' },
    ]);

    expect(() => parser.parse(json)).toThrow('No daily scores (1/10–10/10) were found in this export.');
  });

  it.each([
    ['2026-02-31T22:00:00'],
    ['2026-13-01T22:00:00'],
    ['2026-09-01T24:00:00'],
    ['2026-09-01T12:60:00'],
    ['2026-09-01T12:00:60'],
    ['yesterday'],
  ])('rejects a message with the invalid date %s', (date) => {
    const json = exportOf([{ id: 1, type: 'message', date, text: '9/10' }]);

    expect(() => parser.parse(json)).toThrow(`Invalid message date "${date}" in export.`);
  });

  it('rejects a message without a date', () => {
    const json = exportOf([{ id: 1, type: 'message', text: '9/10' }]);

    expect(() => parser.parse(json)).toThrow('Invalid message date "missing" in export.');
  });

  it.each([
    ['first', '2026-09-01T00:00:00', new Date(2026, 8, 1, 0, 0, 0)],
    ['last', '2026-09-01T23:59:59', new Date(2026, 8, 1, 23, 59, 59)],
  ])('accepts a message in the %s second of a day', (_which, date, sentAt) => {
    const json = exportOf([{ id: 1, type: 'message', date, text: '9/10' }]);

    expect(parser.parse(json).scores).toEqual([{ date: '2026-09-01', score: 9, createdAt: sentAt.getTime() }]);
  });

  it('accepts messages on daylight saving time transition dates', () => {
    const json = exportOf([{ id: 1, type: 'message', date: '2026-03-29T03:15:00', text: '9/10' }]);

    const result = parser.parse(json);
    expect(result.scores).toEqual([
      { date: '2026-03-29', score: 9, createdAt: new Date(2026, 2, 29, 3, 15, 0).getTime() },
    ]);
  });

  it('parses string and entity-array score messages (1/10–10/10), ignores service/empty messages, and records skipped text', () => {
    const json =
      '\uFEFF' +
      exportOf([
        { id: 1, type: 'service', date: '2026-09-01T10:00:00', text: '' },
        { id: 2, type: 'message', date: '2026-09-01T12:00:00', text: '   ' },
        { id: 3, type: 'message', date: '2026-09-01T22:15:00', text: ' 1/10 ' },
        {
          id: 4,
          type: 'message',
          date: '2026-09-02',
          text: [{ type: 'bold', text: '10' }, '/10'],
        },
        { id: 5, type: 'message', date: '2026-09-03T21:00:00', text: '5/10 (yesterday)' },
        { id: 6, type: 'message', date: '2026-09-04T21:00:00', text: '0/10' },
        { id: 7, type: 'message', date: '2026-09-05T21:00:00', text: '11/10' },
      ]);

    const result = parser.parse(json);

    expect(result.scores).toEqual([
      { date: '2026-09-01', score: 1, createdAt: new Date(2026, 8, 1, 22, 15, 0).getTime() },
      { date: '2026-09-02', score: 10, createdAt: new Date(2026, 8, 2, 12, 0, 0).getTime() },
    ]);
    expect(result.duplicateDates).toBe(0);
    expect(result.skippedMessages).toEqual([
      '2026-09-03: "5/10 (yesterday)"',
      '2026-09-04: "0/10"',
      '2026-09-05: "11/10"',
    ]);
  });

  it('keeps the latest score when multiple messages fall on the same date and counts duplicates', () => {
    const json = exportOf([
      { id: 1, type: 'message', date: '2026-09-01T23:30:00', text: '9/10' },
      { id: 2, type: 'message', date: '2026-09-01T21:00:00', text: '7/10' },
    ]);

    const result = parser.parse(json);

    expect(result.scores).toEqual([
      { date: '2026-09-01', score: 9, createdAt: new Date(2026, 8, 1, 23, 30, 0).getTime() },
    ]);
    expect(result.duplicateDates).toBe(1);
  });

  it('truncates long skipped messages to 40 characters', () => {
    const json = exportOf([
      { id: 1, type: 'message', date: '2026-09-01T22:00:00', text: '9/10' },
      { id: 2, type: 'message', date: '2026-09-02T22:00:00', text: 'x'.repeat(41) },
      { id: 3, type: 'message', date: '2026-09-03T22:00:00', text: 'y'.repeat(40) },
    ]);

    const result = parser.parse(json);

    expect(result.skippedMessages).toEqual([`2026-09-02: "${'x'.repeat(40)}…"`, `2026-09-03: "${'y'.repeat(40)}"`]);
  });

  it('parses a 400+ message export in under 1 second', () => {
    const days = Array.from({ length: 450 }, (_, index) => ({
      date: toDateKey(new Date(2025, 0, 1 + index)),
      score: (index % 10) + 1,
    }));
    const json = exportOf(
      days.map(({ date, score }, index) => ({
        id: index + 1,
        type: 'message',
        date: `${date}T22:00:00`,
        text: `${String(score)}/10`,
      })),
    );

    const start = performance.now();
    const result = parser.parse(json);
    const elapsedMs = performance.now() - start;

    expect(result.scores.map(({ date, score }) => ({ date, score }))).toEqual(days);
    expect(result.skippedMessages).toEqual([]);
    expect(elapsedMs).toBeLessThan(1000);
  });
});
