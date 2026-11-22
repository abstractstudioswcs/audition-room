import { NextResponse } from "next/server";
import { performerLinkEmail, sendEmail } from "@/lib/server/email";
import { looksLikeToken, myLink, siteOrigin, tokenHash } from "@/lib/server/links";
import { supabaseAdmin } from "@/lib/supabase/server";

// Emails a performer their private link, once, to the address they checked in with.

export async function POST(request: Request) {
  const body = await request.json().catch(() => ({}));
  if (!looksLikeToken(body.token)) return NextResponse.json({ sent: false }, { status: 400 });
  const admin = supabaseAdmin();
  const { data: row } = await admin
    .from("checkin_tokens")
    .select("kind, link_sent_at, auditioners(name, slot, email, age_band, session_id)")
    .eq("token_hash", tokenHash(body.token))
    .maybeSingle();
  const a = row?.auditioners as unknown as { name: string; slot: number; email: string; age_band: string } | null;
  if (!row || row.kind !== "edit" || row.link_sent_at || !a?.email || a.age_band === "child") {
    return NextResponse.json({ sent: false });
  }
  const { data: info } = await admin.rpc("my_checkin", { token: body.token });
  const production = (info as { info?: { production?: string } } | null)?.info?.production ?? "your audition";
  const sent = await sendEmail(
    performerLinkEmail({ to: a.email, name: a.name, slot: a.slot, production, link: myLink(siteOrigin(request), body.token) }),
  );
  if (sent) await admin.from("checkin_tokens").update({ link_sent_at: new Date().toISOString() }).eq("token_hash", tokenHash(body.token));
  return NextResponse.json({ sent });
}
