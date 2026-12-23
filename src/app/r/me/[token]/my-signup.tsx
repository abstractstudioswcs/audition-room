"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { CheckinFields, type Entry } from "@/components/checkin-form";
import { dayDetails, dayTitle, timeSpan } from "@/lib/days";
import { supabaseBrowser } from "@/lib/supabase/client";
import type { MySignup } from "@/lib/types";

type Load = { state: "loading" } | { state: "missing" } | { state: "error" } | { state: "removed" } | { state: "ready"; me: MySignup };

/** A performer's (or parent's) sign-up page: their days, check in now, change or remove. */
export function MySignupPage() {
  const token = useParams<{ token: string }>().token ?? "";
  const [load, setLoad] = useState<Load>({ state: "loading" });
  const [editing, setEditing] = useState(false);
  const [saved, setSaved] = useState("");

  const fetchMe = useCallback(async () => {
    try {
      const { data, error } = await supabaseBrowser().rpc("my_signup", { token });
      if (error) return setLoad((cur) => (cur.state === "ready" ? cur : { state: "error" }));
      setLoad((cur) => (cur.state === "removed" ? cur : data ? { state: "ready", me: data as MySignup } : { state: "missing" }));
    } catch {
      setLoad((cur) => (cur.state === "ready" ? cur : { state: "error" }));
    }
  }, [token]);

  // Refreshes every 30 seconds so "Check in now" appears when the team opens check-in.
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- first load
    fetchMe();
    const id = setInterval(() => document.visibilityState === "visible" && fetchMe(), 30000);
    return () => clearInterval(id);
  }, [fetchMe]);

  const me = load.state === "ready" ? load.me : null;

  async function save(entry: Entry) {
    const res = await fetch("/api/signup", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ token, entry }) });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(body.error || "Changes didn’t save. Try again.");
    setEditing(false);
    setSaved(body.first_confirm ? (body.emailed ? "Done. We’ve emailed you a confirmation with this link." : "Done. Bookmark this page for audition day.") : "Changes saved.");
    window.scrollTo(0, 0);
    await fetchMe();
  }

  async function remove() {
    const res = await fetch("/api/signup", { method: "DELETE", headers: { "content-type": "application/json" }, body: JSON.stringify({ token }) });
    if (res.ok) setLoad({ state: "removed" });
  }

  const child = me?.age_band === "child";
  const waiting = me?.parent_status === "waiting";

  return (
    <>
      <header className="top">
        <div className="show">
          <small>{me?.info.theatre ?? "Audition Room"}</small>
          <strong>{me?.info.production ?? "My sign-up"}</strong>
        </div>
      </header>
      <main className="page">
        <div className="narrow">
          {load.state === "loading" && <section className="panel"><p className="lede">Loading…</p></section>}
          {load.state === "error" && (
            <section className="panel"><h1 style={{ fontSize: 26 }}>This page didn’t load</h1><p className="lede">Check your connection, then reload.</p></section>
          )}
          {load.state === "missing" && (
            <section className="panel">
              <h1 style={{ fontSize: 26 }}>This link doesn’t work anymore</h1>
              <p className="lede">The sign-up may have been removed. You can still check in when you arrive at auditions.</p>
              <Link className="btn self-start" href="/">Go to Audition Room</Link>
            </section>
          )}
          {load.state === "removed" && (
            <section className="panel"><h1 style={{ fontSize: 26 }}>Sign-up removed</h1><p className="lede">This link won’t work again.</p></section>
          )}
          {me && (
            <>
              {saved && <p className="saved" role="status" style={{ fontSize: 16 }}>{saved}</p>}
              {waiting && me.can_edit ? (
                <section className="panel">
                  <h1 style={{ fontSize: 28 }}>Finish {me.name}’s sign-up</h1>
                  <p className="lede">Pick the audition days you’re coming and add your contact details. It takes about a minute.</p>
                  <CheckinFields kind="signup" mode="parent" band="child" info={me.info} initial={me.entry} initialDays={me.days} submitLabel="Finish sign-up" save={save} />
                  <Remove label={`Remove ${me.name}’s sign-up`} onRemove={remove} />
                </section>
              ) : waiting ? (
                <section className="panel done-card">
                  <h1 style={{ fontSize: 28 }}>Waiting for your parent or guardian</h1>
                  <p className="lede">Once they finish signing you up from the link we sent, your audition days will show here.</p>
                </section>
              ) : (
                <>
                  <section className="panel">
                    <h1 style={{ fontSize: 28 }}>{child ? `${me.name} is signed up` : `You’re signed up, ${me.name}`}</h1>
                    <div className="stack" style={{ gap: 10 }}>
                      {me.days.map((sd) => {
                        const d = me.info.days.find((x) => x.id === sd.session_id);
                        if (!d) return null;
                        const slot = d.slots.find((x) => x.id === sd.slot_id);
                        return (
                          <div key={sd.session_id} className="day-card on">
                            <div className="spread" style={{ alignItems: "center" }}>
                              <span>
                                <strong style={{ fontSize: 17 }}>{dayTitle(d)}</strong>
                                <span className="hint" style={{ display: "block" }}>
                                  {[dayDetails(d), slot ? `Your time: ${timeSpan(slot.start_time, slot.end_time)}` : ""].filter(Boolean).join(" · ")}
                                </span>
                              </span>
                              {sd.checked_in_slot ? (
                                <span className="saved">Checked in as number {sd.checked_in_slot}</span>
                              ) : sd.checkin_code && me.can_edit ? (
                                <Link className="btn primary" href={`/c/${sd.checkin_code}?signup=${token}`}>Check in now</Link>
                              ) : null}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                    <p className="hint">
                      {me.can_edit
                        ? "When the audition team opens check-in on the day, a “Check in now” button appears here."
                        : "Ask your parent or guardian to check you in from their link when you arrive."}
                    </p>
                  </section>
                  {me.can_edit && me.entry && (
                    editing ? (
                      <section className="panel">
                        <div className="spread">
                          <h2 style={{ fontSize: 24 }}>Change {child ? `${me.name}’s` : "your"} sign-up</h2>
                          <button className="btn" type="button" onClick={() => setEditing(false)}>Cancel</button>
                        </div>
                        <CheckinFields kind="signup" mode={child ? "parent" : "edit"} band={me.age_band} info={me.info} initial={me.entry} initialDays={me.days} submitLabel="Save changes" save={save} />
                      </section>
                    ) : (
                      <section className="panel">
                        <h2 style={{ fontSize: 22 }}>Plans changed?</h2>
                        <p className="hint">Change days, parts, conflicts or contact details any time.</p>
                        <button className="btn primary self-start" onClick={() => { setSaved(""); setEditing(true); }}>Change {child ? `${me.name}’s` : "my"} sign-up</button>
                        <Remove label="Remove this sign-up" onRemove={remove} />
                      </section>
                    )
                  )}
                </>
              )}
            </>
          )}
        </div>
      </main>
    </>
  );
}

function Remove({ label, onRemove }: { label: string; onRemove: () => void }) {
  const [armed, setArmed] = useState(false);
  return (
    <button
      className="btn danger self-start"
      onClick={() => {
        if (!armed) {
          setArmed(true);
          setTimeout(() => setArmed(false), 6000);
          return;
        }
        onRemove();
      }}
    >
      {armed ? "Tap again to remove" : label}
    </button>
  );
}
