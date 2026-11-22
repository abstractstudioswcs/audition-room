import type { Metadata } from "next";
import { Suspense } from "react";
import { PageLoading } from "@/components/page-loading";
import { Poster } from "./poster";

export const metadata: Metadata = { title: "Check-in poster · Audition Room" };

export default function Page() {
  return (
    <Suspense fallback={<PageLoading />}>
      <Poster />
    </Suspense>
  );
}
