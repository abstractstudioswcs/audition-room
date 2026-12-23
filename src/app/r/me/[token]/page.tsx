import type { Metadata } from "next";
import { Suspense } from "react";
import { PageLoading } from "@/components/page-loading";
import { MySignupPage } from "./my-signup";

// Private link: keep it out of search engines and referrer headers.
export const metadata: Metadata = {
  title: "My audition sign-up · Audition Room",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

export default function Page() {
  return (
    <Suspense fallback={<PageLoading />}>
      <MySignupPage />
    </Suspense>
  );
}
