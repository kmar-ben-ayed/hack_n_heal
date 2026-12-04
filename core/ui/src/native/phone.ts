/**
 * The phone's notifications (reminders that ring, cards on the lock screen), registered by the patient app.
 * Zone screens only ask whether they work here and ask for a refresh after a change; the app shell schedules
 * what GET /core/me/phone returns. In a browser nothing is registered and screens say so.
 */
export interface PhoneNotifier {
  /** Notifications are allowed on this phone. */
  allowed(): Promise<boolean>;
  /** Asks the API again and replaces every scheduled reminder and pinned card. */
  refresh(): Promise<void>;
}

let notifier: PhoneNotifier | null = null;
export const setPhoneNotifier = (n: PhoneNotifier | null) => void (notifier = n);
export const phoneNotifier = () => notifier;
