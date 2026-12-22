export interface NotificationContent extends Omit<NotificationOptions, 'data'> {
  /** The page a tap opens, such as `pomodoro`. Relative to the app's base href, so without a leading slash. */
  page: string;
}
