const IST_OFFSET = 5.5 * 60 * 60 * 1000;
const DAY = 24 * 60 * 60 * 1000;
const OPEN_HOUR = 9;
const CLOSE_HOUR = 20;

/**
 * Follow-ups go out between 9 am and 8 pm India time. One that falls outside waits for the next 9 am.
 * A step with no delay is an immediate reply to an enquiry, so it is sent whatever the hour.
 */
export function followUpTime(start: Date, afterHours: number): Date {
  const due = new Date(start.getTime() + afterHours * 60 * 60 * 1000);
  if (afterHours === 0) return due;
  const india = due.getTime() + IST_OFFSET;
  const midnight = Math.floor(india / DAY) * DAY;
  const hour = (india - midnight) / (60 * 60 * 1000);
  if (hour >= OPEN_HOUR && hour < CLOSE_HOUR) return due;
  const next = midnight + (hour < OPEN_HOUR ? 0 : DAY) + OPEN_HOUR * 60 * 60 * 1000;
  return new Date(next - IST_OFFSET);
}
