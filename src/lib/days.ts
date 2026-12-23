import { formatDay, formatTime } from "./conflicts";

type DayLike = { name: string; date: string | null; start_time: string; end_time: string; location?: string };

/** "6:00 PM to 9:00 PM", "from 6:00 PM", or "" when no time is set. */
export function timeSpan(start: string, end: string): string {
  if (start && end) return `${formatTime(start)} to ${formatTime(end)}`;
  if (start) return `from ${formatTime(start)}`;
  if (end) return `until ${formatTime(end)}`;
  return "";
}

/** The day's heading: its date when set, otherwise the session name. */
export function dayTitle(d: DayLike): string {
  return d.date ? formatDay(d.date) : d.name;
}

/** Time and place under the heading, plus the session name when a date is shown. */
export function dayDetails(d: DayLike): string {
  return [d.date && d.name ? d.name : "", timeSpan(d.start_time, d.end_time), d.location ?? ""].filter(Boolean).join(" · ");
}

/** Builds time slots every `minutes` from start up to end ("18:00" to "21:00" by 15 gives 12 slots). */
export function makeSlots(start: string, end: string, minutes: number): { start_time: string; end_time: string }[] {
  const toMin = (t: string) => {
    const m = /^(\d{2}):(\d{2})$/.exec(t);
    return m ? Number(m[1]) * 60 + Number(m[2]) : NaN;
  };
  const fmt = (n: number) => `${String(Math.floor(n / 60)).padStart(2, "0")}:${String(n % 60).padStart(2, "0")}`;
  const a = toMin(start), b = toMin(end);
  if (!Number.isFinite(a) || !Number.isFinite(b) || !(minutes >= 5) || b <= a) return [];
  const out: { start_time: string; end_time: string }[] = [];
  for (let t = a; t + minutes <= b && out.length < 100; t += minutes) out.push({ start_time: fmt(t), end_time: fmt(t + minutes) });
  return out;
}
