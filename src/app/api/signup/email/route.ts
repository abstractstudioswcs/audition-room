import { NextResponse } from "next/server";
import { dayDetails, dayTitle } from "@/lib/days";
import { sendEmail, signupLinkEmail } from "@/lib/server/email";
import { looksLikeToken, siteOrigin, tokenHash } from "@/lib/server/links";
import { supabaseAdmin } from "@/lib/supabase/server";
import type { MySignup } from "@/lib/types";

// Emails a performer their sign-up link, once, to the address they gave.

export async function POST(request: Request) {
  const body = await request.json().catch(() => ({}));
  if (!looksLikeToken(body.token)) return NextResponse.json({ sent: false }, { status: 400 });
  const admin = supabaseAdmin();
  const { data: row } = await admin.from("signup_tokens").select("kind, link_sent_at").eq("token_hash", tokenHash(body.token)).maybeSingle();
  if (!row || row.kind !== "edit" || row.link_sent_at) return NextResponse.json({ sent: false });
  const { data } = await admin.rpc("my_signup", { token: body.token });
  const me = data as MySignup | null;
  const to = me?.entry ? (me.age_band === "adult" ? me.entry.email : me.entry.guardian_email || me.entry.email) : "";
  if (!me || !to || me.age_band === "child") return NextResponse.json({ sent: false });
  const days = me.days
    .map((d) => me.info.days.find((x) => x.id === d.session_id))
    .filter((x) => x !== undefined)
    .map((x) => [dayTitle(x), dayDetails(x)].filter(Boolean).join(", "));
  const sent = await sendEmail(signupLinkEmail({ to, name: me.name, production: me.info.production, days, link: `${siteOrigin(request)}/r/me/${body.token}` }));
  if (sent) await admin.from("signup_tokens").update({ link_sent_at: new Date().toISOString() }).eq("token_hash", tokenHash(body.token));
  return NextResponse.json({ sent });
}
