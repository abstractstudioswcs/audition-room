import type { Metadata } from "next";
import { cacheLife } from "next/cache";
import { Suspense } from "react";
import { createClient } from "@supabase/supabase-js";
import { PageLoading } from "@/components/page-loading";
import { SUPABASE_PUBLIC_KEY, SUPABASE_URL } from "@/lib/supabase/env";
import { SignUp } from "./sign-up";

// The link theatres post on Facebook or their website. The preview card names the show.
async function showFor(code: string): Promise<{ production: string; theatre: string } | null> {
  "use cache";
  cacheLife("minutes");
  try {
    const sb = createClient(SUPABASE_URL, SUPABASE_PUBLIC_KEY, { auth: { persistSession: false } });
    const { data } = await sb.rpc("signup_info", { code });
    return data ? { production: data.production, theatre: data.theatre } : null;
  } catch {
    return null;
  }
}

export async function generateMetadata({ params }: { params: Promise<{ code: string }> }): Promise<Metadata> {
  const { code } = await params;
  const show = await showFor(decodeURIComponent(code));
  const title = show ? `Audition for ${show.production} · ${show.theatre}` : "Sign up to audition · Audition Room";
  const description = show
    ? `Sign up for ${show.production} auditions with ${show.theatre}: pick the days you’re coming and the parts you’re interested in.`
    : "Pick the audition days you’re coming and the parts you’re interested in.";
  return { title, description, openGraph: { title, description, type: "website" }, twitter: { card: "summary", title, description } };
}

export default function Page() {
  return (
    <Suspense fallback={<PageLoading />}>
      <SignUp />
    </Suspense>
  );
}
