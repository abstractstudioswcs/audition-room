"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useState } from "react";
import { Qr } from "@/components/qr";
import { useProduction, useSessionProduction } from "@/lib/use-production";

/** A printable sign for the door: scan to check in. */
export function Poster() {
  const sessionId = useParams<{ id: string }>().id;
  const { productionId, missing } = useSessionProduction(sessionId);
  const { data, state } = useProduction(productionId);
  const [origin, setOrigin] = useState("");
  // eslint-disable-next-line react-hooks/set-state-in-effect -- window is only available after mount
  useEffect(() => setOrigin(window.location.origin), []);

  const session = data?.sessions.find((s) => s.id === sessionId);
  if (missing || state === "missing" || state === "error" || (data && !session)) {
    return (
      <main className="page">
        <div className="empty">
          <h2>This poster isn’t available</h2>
          <p className="lede">Sign in with a team account, then open it again from the session.</p>
          <Link className="btn" href="/app">Back to your theatres</Link>
        </div>
      </main>
    );
  }
  if (!data || !session || !origin) return <main className="page"><p className="lede">Loading…</p></main>;

  const link = `${origin}/c/${session.checkin_code}`;
  return (
    <>
      <div className="poster-tools no-print">
        <Link className="btn" href={`/app/s/${sessionId}`}>Back</Link>
        <button className="btn primary" onClick={() => window.print()}>Print</button>
        <span className="hint">Prints on one letter page. Tape it by the door and on the sign-in table.</span>
      </div>
      <main className="poster">
        <p className="poster-kicker">{data.theatre.name}</p>
        <h1>{data.production.title}</h1>
        <p className="poster-sub">Auditions{session.name ? ` · ${session.name}` : ""}</p>
        <div className="poster-qr">
          <Qr link={link} size={340} alt="QR code to check in" />
        </div>
        <h2>Check in here</h2>
        <p className="poster-how">Scan with your phone’s camera.</p>
        <p className="poster-how">
          Or go to <strong>{origin.replace(/^https?:\/\//, "")}</strong> and enter code <span className="code">{session.checkin_code}</span>
        </p>
        <ol className="poster-steps">
          <li>Tell us your song and upload your music for the pianist.</li>
          <li>Tap the rehearsal dates you can’t make.</li>
          <li>Get your audition number and watch the line on your phone.</li>
        </ol>
        <p className="poster-small">Under 13? Enter your first name and a parent’s email. They’ll finish your check-in.</p>
      </main>
    </>
  );
}
