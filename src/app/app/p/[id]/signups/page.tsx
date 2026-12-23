import type { Metadata } from "next";
import { Suspense } from "react";
import { PageLoading } from "@/components/page-loading";
import { SignupsBoard } from "./signups-board";

export const metadata: Metadata = { title: "Sign-ups · Audition Room" };

export default function Page() {
  return (
    <Suspense fallback={<PageLoading />}>
      <SignupsBoard />
    </Suspense>
  );
}
