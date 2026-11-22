import type { Metadata } from "next";
import { Suspense } from "react";
import { PageLoading } from "@/components/page-loading";
import { HallwayScreen } from "./screen";

export const metadata: Metadata = { title: "Hallway screen · Audition Room" };

export default function Page() {
  return (
    <Suspense fallback={<PageLoading />}>
      <HallwayScreen />
    </Suspense>
  );
}
