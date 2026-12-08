import { describe, expect, it } from 'vitest';
import { TimeLog } from '../../types';
import { formatClock, formatDurationShort, getElapsedSeconds } from '../time';

describe('time utilities', () => {
  it('formats clock strings correctly', () => {
    expect(formatClock(0)).toBe('00:00:00');
    expect(formatClock(65)).toBe('00:01:05');
    expect(formatClock(3661)).toBe('01:01:01');
  });

  it('formats short durations correctly', () => {
    expect(formatDurationShort(0)).toBe('0m');
    expect(formatDurationShort(45)).toBe('45s');
    expect(formatDurationShort(600)).toBe('10m');
    expect(formatDurationShort(3600)).toBe('1h');
    expect(formatDurationShort(5400)).toBe('1h 30m');
  });

  it('computes elapsed seconds for stopped and running logs', () => {
    const stopped: TimeLog = {
      id: 'tl1',
      taskId: 't1',
      userId: 'u1',
      startTime: '2026-01-01T00:00:00.000Z',
      endTime: '2026-01-01T00:05:00.000Z',
      durationSeconds: 300,
      note: '',
      isRunning: false,
      createdAt: '2026-01-01T00:00:00.000Z',
    };
    expect(getElapsedSeconds(stopped)).toBe(300);

    const running: TimeLog = {
      ...stopped,
      isRunning: true,
      endTime: null,
      durationSeconds: 0,
    };
    const nowMs = new Date('2026-01-01T00:02:30.000Z').getTime();
    expect(getElapsedSeconds(running, nowMs)).toBe(150);
  });
});
