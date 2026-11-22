"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { CheckinFields, type Entry } from "@/components/checkin-form";
import { supabaseBrowser } from "@/lib/supabase/client";
import type { MyCheckin } from "@/lib/types";

type Load = { state: "loading" } | { state: "missing" } | { state: "error" } | { state: "removed" } | { state: "ready"; me: MyCheckin };

const POLL_MS = 8000;

export function MyCheckinPage() {
  const token = useParams<{ token: string }>().token ?? "";
  const [load, setLoad] = useState<Load>({ state: "loading" });
  const [editing, setEditing] = useState(false);
  const [saved, setSaved] = useState("");

  const fetchMe = useCallback(async () => {
    try {
      const { data, error } = await supabaseBrowser().rpc("my_checkin", { token });
      if (error) return setLoad((cur) => (cur.state === "ready" ? cur : { state: "error" }));
      setLoad((cur) => (cur.state === "removed" ? cur : data ? { state: "ready", me: data as MyCheckin } : { state: "missing" }));
    } catch {
      setLoad((cur) => (cur.state === "ready" ? cur : { state: "error" }));
    }
  }, [token]);

  // Keeps the place in line current while the page is open.
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- first load
    fetchMe();
    const id = setInterval(() => {
      if (document.visibilityState === "visible") fetchMe();
    }, POLL_MS);
    const onVisible = () => document.visibilityState === "visible" && fetchMe();
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      clearInterval(id);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [fetchMe]);

  const me = load.state === "ready" ? load.me : null;

  async function save(entry: Entry) {
    const res = await fetch("/api/me", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ token, entry }),
    });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(body.error || "Changes didn’t save. Try again.");
    setEditing(false);
    setSaved(
      body.first_confirm
        ? `Done. ${body.emailed ? "We’ve emailed you a confirmation with this link. " : "Bookmark this page to make changes later. "}`
        : "Changes saved.",
    );
    window.scrollTo(0, 0);
    await fetchMe();
  }

  return (
    <>
      <header className="top">
        <div className="show">
          <small>{me?.info.theatre ?? "Audition Room"}</small>
          <strong>{me?.info.production ?? "My check-in"}</strong>
        </div>
      </header>
      <main className="page">
        <div className="narrow">
          {load.state === "loading" && <section className="panel"><p className="lede">Loading…</p></section>}
          {load.state === "error" && (
            <section className="panel">
              <h1 style={{ fontSize: 26 }}>This page didn’t load</h1>
              <p className="lede">Check your connection, then reload.</p>
            </section>
          )}
          {load.state === "missing" && (
            <section className="panel">
              <h1 style={{ fontSize: 26 }}>This link doesn’t work anymore</h1>
              <p className="lede">The check-in may have been removed. Ask someone on the audition team if you need help.</p>
              <Link className="btn self-start" href="/">Go to Audition Room</Link>
            </section>
          )}
          {load.state === "removed" && (
            <section className="panel">
              <h1 style={{ fontSize: 26 }}>Check-in removed</h1>
              <p className="lede">The check-in, music and photo are deleted. This link won’t work again.</p>
            </section>
          )}
          {me && (
            <>
              {saved && <p className="saved" role="status" style={{ fontSize: 16 }}>{saved}</p>}
              {me.parent_status === "waiting" && me.can_edit ? (
                <ParentFinish me={me} token={token} save={save} />
              ) : (
                <>
                  <Status me={me} />
                  {me.can_edit && me.entry && (
                    editing ? (
                      <section className="panel">
                        <div className="spread">
                          <h2 style={{ fontSize: 24 }}>Change {me.age_band === "child" ? `${me.name}’s` : "your"} check-in</h2>
                          <button className="btn" type="button" onClick={() => setEditing(false)}>Cancel</button>
                        </div>
                        <CheckinFields
                          mode={me.age_band === "child" ? "parent" : "edit"}
                          band={me.age_band}
                          info={me.info}
                          initial={me.entry}
                          auth={{ token }}
                          submitLabel="Save changes"
                          save={save}
                        />
                      </section>
                    ) : (
                      <Manage me={me} token={token} onEdit={() => { setSaved(""); setEditing(true); }} onRemoved={() => setLoad({ state: "removed" })} />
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

/* ---------- place in line ---------- */

function Status({ me }: { me: MyCheckin }) {
  const child = me.age_band === "child";
  let headline: string;
  let detail = "";
  if (me.parent_status === "waiting") {
    headline = "Waiting for your parent or guardian";
    detail = "You’ll be called to sing once they finish your check-in from the link we sent them.";
  } else if (me.status === "singing") {
    headline = child ? `${me.name} is up now` : "You’re up!";
    detail = "Head into the audition room.";
  } else if (me.status === "done") {
    headline = "All done";
    detail = `Thanks for auditioning${child ? "" : `, ${me.name}`}. The team will be in touch about callbacks.`;
  } else if (me.ahead === 0) {
    headline = child ? `${me.name} is next` : "You’re next";
    detail = "Head to the door of the audition room.";
  } else {
    headline = `${me.ahead} ${me.ahead === 1 ? "person" : "people"} ahead of ${child ? me.name : "you"}`;
    detail = me.ahead <= 2 ? "Almost there. Stay close to the audition room." : "Warm up and stay nearby.";
  }
  const close = me.status === "singing" || (me.status === "waiting" && me.parent_status !== "waiting" && me.ahead === 0);

  return (
    <section className="panel done-card" aria-live="polite">
      <p className="lede">{child ? `${me.name}’s audition number` : `${me.name}, your audition number`}</p>
      <div className="slot">{me.slot}</div>
      <h1 style={{ fontSize: 30, color: close ? "var(--accent)" : undefined }}>{headline}</h1>
      {detail && <p className="lede">{detail}</p>}
      {me.now_slot && me.status === "waiting" ? <p className="hint">Singing now: number {me.now_slot}</p> : null}
      <p className="hint">This page updates by itself. Keep it open.</p>
    </section>
  );
}

/* ---------- change or remove ---------- */

function Manage({ me, token, onEdit, onRemoved }: { me: MyCheckin; token: string; onEdit: () => void; onRemoved: () => void }) {
  const [armed, setArmed] = useState(false);
  const [msg, setMsg] = useState("");
  const child = me.age_band === "child";

  async function remove() {
    if (!armed) {
      setArmed(true);
      setTimeout(() => setArmed(false), 6000);
      return;
    }
    setMsg("Removing…");
    const res = await fetch("/api/me", { method: "DELETE", headers: { "content-type": "application/json" }, body: JSON.stringify({ token }) });
    if (res.ok) onRemoved();
    else setMsg("Not removed. Try again.");
  }

  return (
    <section className="panel">
      <h2 style={{ fontSize: 22 }}>Need to change something?</h2>
      <p className="hint">Change the song, music, characters or conflicts any time. The audition team sees changes right away.</p>
      <button className="btn primary big self-start" onClick={onEdit}>Change {child ? `${me.name}’s` : "my"} check-in</button>
      <hr style={{ border: 0, borderTop: "1px solid var(--line)", margin: "6px 0" }} />
      <h2 style={{ fontSize: 18 }}>Remove {child ? `${me.name}’s` : "my"} information</h2>
      <p className="hint">Deletes the check-in, music, photo and the team’s notes. This can’t be undone.</p>
      <div className="inline">
        <button className="btn danger" onClick={remove}>{armed ? "Tap again to delete everything" : "Remove this check-in"}</button>
        <span className="saved" role="status">{msg}</span>
      </div>
    </section>
  );
}

/* ---------- parent finishes an under-13 check-in ---------- */

function ParentFinish({ me, token, save }: { me: MyCheckin; token: string; save: (e: Entry) => Promise<void> }) {
  const [armed, setArmed] = useState(false);
  const [removed, setRemoved] = useState(false);

  if (removed) {
    return (
      <section className="panel">
        <h1 style={{ fontSize: 26 }}>Check-in removed</h1>
        <p className="lede">Everything about {me.name}’s check-in is deleted.</p>
      </section>
    );
  }

  return (
    <section className="panel">
      <p className="hint">{me.info.theatre} · {me.info.production}</p>
      <h1 style={{ fontSize: 28 }}>Finish {me.name}’s check-in</h1>
      <p className="lede">
        {me.name} is number {me.slot} and won’t be called to sing until you finish. It takes about two minutes.
      </p>
      <CheckinFields mode="parent" band="child" info={me.info} initial={me.entry} auth={{ token }} submitLabel="Finish check-in" save={save} />
      <hr style={{ border: 0, borderTop: "1px solid var(--line)", margin: "6px 0" }} />
      <p className="hint">Didn’t expect this? Remove the check-in and we’ll delete {me.name}’s name and your email.</p>
      <button
        className="btn danger self-start"
        onClick={async () => {
          if (!armed) {
            setArmed(true);
            setTimeout(() => setArmed(false), 6000);
            return;
          }
          const res = await fetch("/api/me", { method: "DELETE", headers: { "content-type": "application/json" }, body: JSON.stringify({ token }) });
          if (res.ok) setRemoved(true);
        }}
      >
        {armed ? "Tap again to remove" : "Remove this check-in"}
      </button>
    </section>
  );
}
