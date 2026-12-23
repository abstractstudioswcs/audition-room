import { NextResponse } from "next/server";
import { parentSignupConfirmEmail, sendEmail } from "@/lib/server/email";
import { looksLikeToken, siteOrigin } from "@/lib/server/links";
import { supabaseAdmin } from "@/lib/supabase/server";

// Change or remove a sign-up from its private link. Also how a parent
// finishes an under-13 sign-up.

const FRIENDLY = /isn't valid anymore|Pick at least|isn't part of|Check the|parent or guardian/;

export async function POST(request: Request) {
  const body = await request.json().catch(() => ({}));
  if (!looksLikeToken(body.token) || typeof body.entry !== "object" || !body.entry) {
    return NextResponse.json({ error: "That link isn’t valid." }, { status: 400 });
  }
  const admin = supabaseAdmin();
  const { data, error } = await admin.rpc("update_my_signup", { token: body.token, entry: body.entry });
  if (error) return NextResponse.json({ error: FRIENDLY.test(error.message) ? `${error.message}.` : "Changes didn’t save. Try again." }, { status: 400 });
  const r = data as { first_confirm: boolean; name: string; guardian_email: string; production: string };
  let emailed = false;
  if (r.first_confirm && r.guardian_email) {
    const keep = Boolean((body.entry as { consent_keep?: boolean }).consent_keep);
    emailed = await sendEmail(
      parentSignupConfirmEmail({ to: r.guardian_email, child: r.name, production: r.production, link: `${siteOrigin(request)}/r/me/${body.token}`, keepDays: keep ? 365 : 90 }),
    );
  }
  return NextResponse.json({ ok: true, first_confirm: r.first_confirm, emailed });
}

export async function DELETE(request: Request) {
  const body = await request.json().catch(() => ({}));
  if (!looksLikeToken(body.token)) return NextResponse.json({ error: "That link isn’t valid." }, { status: 400 });
  const { error } = await supabaseAdmin().rpc("remove_my_signup", { token: body.token });
  if (error) return NextResponse.json({ error: "That link isn’t valid anymore." }, { status: 400 });
  return NextResponse.json({ ok: true });
}
