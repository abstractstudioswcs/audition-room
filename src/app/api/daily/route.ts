import { NextResponse } from "next/server";
import { timeSpan } from "@/lib/days";
import { emailConfigured, sendEmail, signupReminderEmail } from "@/lib/server/email";
import { siteOrigin } from "@/lib/server/links";
import { supabaseAdmin } from "@/lib/supabase/server";

// Runs once a day (vercel.json): emails day-before reminders to people who
// signed up, then deletes under-13 records past their keep date.

type Reminder = {
  to: string; name: string; age_band: string; production: string; theatre: string; token: string;
  days: { name: string; start_time: string; end_time: string; location: string; slot_start: string | null; slot_end: string | null }[];
};

export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || request.headers.get("authorization") !== `Bearer ${secret}`) {
    return NextResponse.json({ error: "Not allowed" }, { status: 401 });
  }
  const admin = supabaseAdmin();
  const origin = siteOrigin(request);

  // Reminders: auditions dated tomorrow. Runs mid-morning US time, when the UTC date matches.
  let reminded = 0;
  if (emailConfigured()) {
    const tomorrow = new Date(Date.now() + 24 * 3600 * 1000).toISOString().slice(0, 10);
    const { data } = await admin.rpc("take_signup_reminders", { for_date: tomorrow });
    for (const r of (data as Reminder[] | null) ?? []) {
      const days = r.days.map((d) => {
        const slot = d.slot_start ? `your time slot is ${timeSpan(d.slot_start, d.slot_end ?? "")}` : timeSpan(d.start_time, d.end_time);
        return [d.name, slot, d.location].filter(Boolean).join(", ");
      });
      const ok = await sendEmail(
        signupReminderEmail({ to: r.to, name: r.name, child: r.age_band === "child", production: r.production, theatre: r.theatre, days, link: `${origin}/r/me/${r.token}` }),
      );
      if (ok) reminded++;
    }
  }

  // Cleanup: under-13 check-ins and sign-ups past their keep date.
  const now = new Date().toISOString();
  const { data: rows } = await admin.from("auditioners").select("id, files, headshot_path").lt("keep_until", now).limit(500);
  const list = (rows ?? []) as { id: string; files: { path: string }[]; headshot_path: string }[];
  const paths = list.flatMap((r) => [...r.files.map((f) => f.path), r.headshot_path].filter(Boolean));
  for (let i = 0; i < paths.length; i += 100) await admin.storage.from("music").remove(paths.slice(i, i + 100));
  if (list.length) await admin.from("auditioners").delete().in("id", list.map((r) => r.id));
  const { count } = await admin.from("signups").delete({ count: "exact" }).lt("keep_until", now);

  return NextResponse.json({ reminded, deleted_checkins: list.length, deleted_signups: count ?? 0 });
}
