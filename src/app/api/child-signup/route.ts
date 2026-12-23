import { NextResponse } from "next/server";
import { emailConfigured, parentSignupInviteEmail, sendEmail } from "@/lib/server/email";
import { siteOrigin } from "@/lib/server/links";
import { supabaseAdmin } from "@/lib/supabase/server";

// Under-13 sign-up, step one: first name and a parent's email. The parent gets
// a private link to finish; the child's device only gets a status link.

export async function POST(request: Request) {
  const body = await request.json().catch(() => ({}));
  const code = typeof body.code === "string" ? body.code : "";
  const first = typeof body.first_name === "string" ? body.first_name : "";
  const parentEmail = typeof body.parent_email === "string" ? body.parent_email : "";

  const { data, error } = await supabaseAdmin().rpc("start_child_signup", { code, first_name: first, parent_email: parentEmail });
  if (error) {
    const known = /isn't valid|closed|first name|guardian email|Already signed up/.exec(error.message);
    return NextResponse.json({ error: known ? `${error.message}.` : "Sign-up didn’t save. Try again." }, { status: 400 });
  }
  const r = data as { name: string; parent_token: string; status_token: string; production: string; theatre: string };
  const parentLink = `${siteOrigin(request)}/r/me/${r.parent_token}`;
  const emailed = emailConfigured()
    ? await sendEmail(parentSignupInviteEmail({ to: parentEmail.trim(), child: r.name, production: r.production, theatre: r.theatre, link: parentLink }))
    : false;
  return NextResponse.json({ name: r.name, status_token: r.status_token, emailed, parent_link: emailed ? null : parentLink });
}
