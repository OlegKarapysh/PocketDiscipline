import type { EngagementType } from './engagement-type.enum';
import type { PomodoroSessionStatus } from './pomodoro-session-status.enum';

export interface PomodoroSession {
  id: string;
  durationMinutes: number;
  engagementType: EngagementType;
  startTime: number;
  endTime?: number;
  status: PomodoroSessionStatus;
  rewardEarned?: number;
}

/**
 * The moment a completed session counts at, for its reward and for the statistics: when it completed.
 * `endTime` is optional on the row, so a session without one counts when it started.
 */
export function creditedAt(session: PomodoroSession): number {
  return session.endTime ?? session.startTime;
}
