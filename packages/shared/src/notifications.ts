export const NOTIFICATION_CATEGORIES = [
  "stage",
  "document",
  "release",
  "signature",
  "certificate"
] as const;
export type NotificationCategory = (typeof NOTIFICATION_CATEGORIES)[number];
