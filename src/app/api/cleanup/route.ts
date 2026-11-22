import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase/server";

// Daily cleanup (vercel.json cron): deletes under-13 check-ins past their keep
// date, including unfinished ones a parent never completed, and their files.

export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || request.headers.get("authorization") !== `Bearer ${secret}`) {
    return NextResponse.json({ error: "Not allowed" }, { status: 401 });
  }
  const admin = supabaseAdmin();
  const { data, error } = await admin
    .from("auditioners")
    .select("id, files, headshot_path")
    .lt("keep_until", new Date().toISOString())
    .limit(500);
  if (error) return NextResponse.json({ error: "Cleanup couldn’t read check-ins" }, { status: 500 });
  const rows = (data ?? []) as { id: string; files: { path: string }[]; headshot_path: string }[];
  const paths = rows.flatMap((r) => [...r.files.map((f) => f.path), r.headshot_path].filter(Boolean));
  for (let i = 0; i < paths.length; i += 100) await admin.storage.from("music").remove(paths.slice(i, i + 100));
  if (rows.length) await admin.from("auditioners").delete().in("id", rows.map((r) => r.id));
  return NextResponse.json({ deleted: rows.length });
}
