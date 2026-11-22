import { NextResponse } from "next/server";
import { emailConfigured } from "@/lib/server/email";

// Lets Setup warn the team when parent emails can't be sent.
export async function GET() {
  return NextResponse.json({ configured: emailConfigured() });
}
