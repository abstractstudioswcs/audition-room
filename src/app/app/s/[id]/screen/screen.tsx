"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useState } from "react";
import { Qr } from "@/components/qr";
import { sessionQueue } from "@/lib/queue";
import type { Auditioner } from "@/lib/types";
import { useProduction, useSessionProduction } from "@/lib/use-production";

const NAMES_KEY = "audition-room:screen-names";

/**
 * A screen for the hallway or holding room: who's singing, who's next and
 * who's on deck, by number. First names are off by default.
 */
export function HallwayScreen() {
  const sessionId = useParams<{ id: string }>().id;
  const { productionId, missing } = useSessionProduction(sessionId);
  const { data, state, live } = useProduction(productionId);
  const [names, setNames] = useState(false);
  const [origin, setOrigin] = useState("");

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- window and localStorage are only available after mount
    setOrigin(window.location.origin);
    try {
      setNames(localStorage.getItem(NAMES_KEY) === "1");
    } catch {
      // Private browsing: numbers only.
    }
  }, []);

  // Keep the screen awake while it's showing.
  useEffect(() => {
    type Lock = { release: () => Promise<void> };
    let lock: Lock | null = null;
    const nav = navigator as Navigator & { wakeLock?: { request: (t: "screen") => Promise<Lock> } };
    const grab = () => nav.wakeLock?.request("screen").then((l) => (lock = l), () => {});
    grab();
    const again = () => document.visibilityState === "visible" && grab();
    document.addEventListener("visibilitychange", again);
    return () => {
      document.removeEventListener("visibilitychange", again);
      lock?.release().catch(() => {});
    };
  }, []);

  const session = data?.sessions.find((s) => s.id === sessionId);
  if (missing || state === "missing" || state === "error" || (data && !session)) {
    return (
      <main className="page">
        <div className="empty">
          <h2>This screen isn’t available</h2>
          <p className="lede">Sign in with a team account, then open it again from the session.</p>
          <Link className="btn" href="/app">Back to your theatres</Link>
        </div>
      </main>
    );
  }
  if (!data || !session) return <main className="hall"><p className="hall-quiet">Loading…</p></main>;

  const q = sessionQueue(data.auditioners, session);
  const label = (a?: Auditioner | null) => (a ? (names ? `${a.slot} · ${a.name.split(" ")[0]}` : String(a.slot)) : "—");
  const later = q.waiting.slice(2, 8);
  const checkinLink = `${origin}/c/${session.checkin_code}`;

  return (
    <main className="hall">
      <header className="hall-top">
        <div>
          <small>{data.theatre.name} · {session.name}</small>
          <strong>{data.production.title}</strong>
        </div>
        <div className="hall-tools">
          {!live && <span className="hall-quiet">Reconnecting…</span>}
          <label className="follow" style={{ padding: 0, color: "inherit" }}>
            <input
              type="checkbox"
              checked={names}
              onChange={(e) => {
                setNames(e.target.checked);
                try {
                  localStorage.setItem(NAMES_KEY, e.target.checked ? "1" : "0");
                } catch {
                  // Not remembered.
                }
              }}
            />
            Show first names
          </label>
          <button className="switch" onClick={() => document.documentElement.requestFullscreen?.().catch(() => {})}>Full screen</button>
          <Link className="switch" href={`/app/s/${sessionId}`}>Close</Link>
        </div>
      </header>

      <div className="hall-board" aria-live="polite">
        <section className="hall-now">
          <span className="hall-label">Singing now</span>
          <span className="hall-num">{label(q.current)}</span>
        </section>
        <section className="hall-next">
          <span className="hall-label">Next</span>
          <span className="hall-num">{label(q.next)}</span>
          {q.next && <span className="hall-cue">Please wait by the door</span>}
        </section>
        <section className="hall-deck">
          <span className="hall-label">On deck</span>
          <span className="hall-num">{label(q.onDeck)}</span>
          {q.onDeck && <span className="hall-cue">Get your music ready</span>}
        </section>
      </div>

      <footer className="hall-foot">
        <div>
          {later.length > 0 && (
            <p className="hall-later">
              <span className="hall-label">Then</span> {later.map((a) => label(a)).join("   ")}
              {q.waiting.length > 8 ? `   +${q.waiting.length - 8} more` : ""}
            </p>
          )}
          {q.parentPending.length > 0 && (
            <p className="hall-quiet">
              Waiting for a parent to finish: {q.parentPending.map((a) => label(a)).join(", ")}
            </p>
          )}
          {!q.current && !q.next && <p className="hall-later">{q.mine.length ? "That’s everyone. Thank you!" : "Check in to get your number."}</p>}
        </div>
        {session.checkin_open && origin && (
          <div className="hall-qr">
            <Qr link={checkinLink} size={150} alt="QR code to check in" />
            <span>
              <strong>Not checked in?</strong>
              <br />
              Scan, or enter code <span className="code">{session.checkin_code}</span>
              <br />
              at {origin.replace(/^https?:\/\//, "")}
            </span>
          </div>
        )}
      </footer>
    </main>
  );
}
