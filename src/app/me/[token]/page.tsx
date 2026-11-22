import type { Metadata } from "next";
import { Suspense } from "react";
import { PageLoading } from "@/components/page-loading";
import { MyCheckinPage } from "./my-checkin";

// Private link: keep it out of search engines and out of referrer headers.
export const metadata: Metadata = {
  title: "My check-in · Audition Room",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

export default function Page() {
  return (
    <Suspense fallback={<PageLoading />}>
      <MyCheckinPage />
    </Suspense>
  );
}
