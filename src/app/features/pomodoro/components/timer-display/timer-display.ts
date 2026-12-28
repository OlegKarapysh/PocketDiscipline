import { Component, computed, inject } from '@angular/core';
import { ProgressRing } from '../../../../shared/components/progress-ring/progress-ring';
import { PomodoroTimerService } from '../../services/pomodoro-timer.service';

@Component({
  selector: 'app-timer-display',
  imports: [ProgressRing],
  templateUrl: './timer-display.html',
  styleUrl: './timer-display.scss',
})
export class TimerDisplay {
  private readonly timerService = inject(PomodoroTimerService);

  readonly isActive = this.timerService.isActive;

  // Close to the largest that leaves the Today card on the first screen of a 360 × 640 phone.
  readonly ringDiameter = 192;

  readonly percentLeft = computed(
    () => (this.timerService.timeRemaining() / (this.timerService.durationMinutes() * 60)) * 100,
  );

  readonly formattedTime = computed(() => {
    const totalSeconds = this.timerService.timeRemaining();
    const minutes = Math.floor(totalSeconds / 60);
    const seconds = totalSeconds % 60;
    return `${minutes.toString().padStart(2, '0')}:${seconds.toString().padStart(2, '0')}`;
  });
}
