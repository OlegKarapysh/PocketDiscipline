import { TestBed } from '@angular/core/testing';
import { firstValueFrom, from } from 'rxjs';
import { UserService } from '../../../core/services/user.service';

/**
 * Waits until the components created so far have received the user row for the first time. The export
 * actions drop a ready backup on every emission of it, and a live query starts in a timer, so on a slow
 * machine the first emission can come after a quick export. This query starts last, so it emits last.
 */
export async function userLoaded(): Promise<void> {
  await firstValueFrom(from(TestBed.inject(UserService).user$));
}
