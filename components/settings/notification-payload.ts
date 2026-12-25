export interface NotificationForm {
  longTimerEnabled: boolean;
  longTimerThreshold: string;
  dailyReminderEnabled: boolean;
  dailyReminderTime: string;
}

export interface NotificationPayload {
  longTimerEnabled: boolean;
  longTimerThreshold?: number;
  dailyReminderEnabled: boolean;
  dailyReminderTime?: string;
}

/** PATCH body for the alerts card. A cleared field is omitted, so the saved
 *  value stays instead of being overwritten with "" or NaN. */
export function notificationPayload(form: NotificationForm): NotificationPayload {
  const threshold = parseInt(form.longTimerThreshold, 10);
  return {
    longTimerEnabled: form.longTimerEnabled,
    ...(threshold > 0 ? { longTimerThreshold: threshold } : {}),
    dailyReminderEnabled: form.dailyReminderEnabled,
    ...(form.dailyReminderTime ? { dailyReminderTime: form.dailyReminderTime } : {}),
  };
}
