import { NextResponse } from "next/server";
import { parentConfirmEmail, sendEmail } from "@/lib/server/email";
import { looksLikeToken, myLink, siteOrigin } from "@/lib/server/links";
import { supabaseAdmin } from "@/lib/supabase/server";

// Change or remove a check-in from a performer's (or parent's) private link.

const FRIENDLY = /isn't valid anymore|Add a song|Pick how|Check the|parent or guardian|doesn't belong/;

export async function POST(request: Request) {
  const body = await request.json().catch(() => ({}));
  if (!looksLikeToken(body.token) || typeof body.entry !== "object" || !body.entry) {
    return NextResponse.json({ error: "That link isn’t valid." }, { status: 400 });
  }
  const admin = supabaseAdmin();
  const { data, error } = await admin.rpc("update_my_checkin", { token: body.token, entry: body.entry });
  if (error) {
    return NextResponse.json({ error: FRIENDLY.test(error.message) ? `${error.message}.` : "Changes didn’t save. Try again." }, { status: 400 });
  }
  const r = data as {
    first_confirm: boolean; slot: number; name: string; age_band: string; guardian_email: string;
    old_paths: string[]; new_paths: string[];
  };

  // Files that were replaced are deleted.
  const gone = r.old_paths.filter((p) => !r.new_paths.includes(p));
  if (gone.length) await admin.storage.from("music").remove(gone);

  let emailed = false;
  if (r.first_confirm && r.guardian_email) {
    const { data: info } = await admin.rpc("my_checkin", { token: body.token });
    const keep = Boolean((info as { entry?: { consent_keep?: boolean } } | null)?.entry?.consent_keep);
    emailed = await sendEmail(
      parentConfirmEmail({
        to: r.guardian_email,
        child: r.name,
        slot: r.slot,
        production: (info as { info?: { production?: string } } | null)?.info?.production ?? "the audition",
        link: myLink(siteOrigin(request), body.token),
        keepDays: keep ? 365 : 90,
      }),
    );
  }
  return NextResponse.json({ ok: true, first_confirm: r.first_confirm, emailed });
}

export async function DELETE(request: Request) {
  const body = await request.json().catch(() => ({}));
  if (!looksLikeToken(body.token)) return NextResponse.json({ error: "That link isn’t valid." }, { status: 400 });
  const admin = supabaseAdmin();
  const { data, error } = await admin.rpc("remove_my_checkin", { token: body.token });
  if (error) return NextResponse.json({ error: "That link isn’t valid anymore." }, { status: 400 });
  const paths = (data as string[]) ?? [];
  if (paths.length) await admin.storage.from("music").remove(paths);
  return NextResponse.json({ ok: true });
}
