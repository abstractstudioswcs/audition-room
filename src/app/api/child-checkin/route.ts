import { NextResponse } from "next/server";
import { emailConfigured, parentInviteEmail, sendEmail } from "@/lib/server/email";
import { myLink, siteOrigin } from "@/lib/server/links";
import { supabaseAdmin } from "@/lib/supabase/server";

// Under-13 check-in, step one. The child gives a first name and a parent's
// email. The parent gets a private link to finish; the child's device only
// gets a link that shows the queue.

export async function POST(request: Request) {
  let body: { code?: unknown; first_name?: unknown; parent_email?: unknown };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Send the check-in code, a first name and a parent email." }, { status: 400 });
  }
  const code = typeof body.code === "string" ? body.code : "";
  const first = typeof body.first_name === "string" ? body.first_name : "";
  const parentEmail = typeof body.parent_email === "string" ? body.parent_email : "";

  const { data, error } = await supabaseAdmin().rpc("start_child_checkin", { code, first_name: first, parent_email: parentEmail });
  if (error) {
    const known = /isn't valid|closed|first name|guardian email|Already checked in as number \d+/.exec(error.message);
    return NextResponse.json({ error: known ? error.message : "Check-in didn’t save. Try again." }, { status: 400 });
  }
  const r = data as { slot: number; name: string; parent_token: string; status_token: string; production: string; theatre: string };
  const origin = siteOrigin(request);
  const parentLink = myLink(origin, r.parent_token);
  const emailed = emailConfigured()
    ? await sendEmail(parentInviteEmail({ to: parentEmail.trim(), child: r.name, production: r.production, theatre: r.theatre, link: parentLink }))
    : false;

  return NextResponse.json({
    slot: r.slot,
    name: r.name,
    status_token: r.status_token,
    emailed,
    // Without email, the parent scans this from the child's screen while standing with them.
    parent_link: emailed ? null : parentLink,
  });
}
