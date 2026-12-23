"use client";

import Link from "next/link";
import { useParams, useSearchParams } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";
import { AgeQuestion, CheckinFields } from "@/components/checkin-form";
import { Qr } from "@/components/qr";
import { supabaseBrowser } from "@/lib/supabase/client";
import type { AgeBand, CheckinInfo, MySignup } from "@/lib/types";

type Load = { state: "loading" } | { state: "missing" } | { state: "error" } | { state: "ready"; info: CheckinInfo };

type Done =
  | { kind: "performer"; name: string; slot: number; token: string; emailed: boolean | null }
  | { kind: "child"; name: string; slot: number; statusToken: string; emailed: boolean; parentLink: string | null };

export function CheckIn() {
  const code = decodeURIComponent(useParams<{ code: string }>().code ?? "");
  const [load, setLoad] = useState<Load>({ state: "loading" });
  const [done, setDone] = useState<Done | null>(null);
  const [band, setBand] = useState<AgeBand | null>(null);
  const [formKey, setFormKey] = useState(0);
  // Arriving from a sign-up link: details are filled in from the sign-up.
  const signupToken = useSearchParams().get("signup") ?? "";
  const [signup, setSignup] = useState<MySignup | null>(null);

  useEffect(() => {
    if (!signupToken) return;
    let alive = true;
    Promise.resolve()
      .then(() => supabaseBrowser().rpc("my_signup", { token: signupToken }))
      .then(({ data }) => {
        const me = data as MySignup | null;
        if (alive && me?.can_edit && me.entry && me.parent_status !== "waiting") setSignup(me);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [signupToken]);

  useEffect(() => {
    let alive = true;
    Promise.resolve()
      .then(() => supabaseBrowser().rpc("checkin_info", { code }))
      .then(({ data, error }) => {
        if (!alive) return;
        if (error) setLoad({ state: "error" });
        else if (!data) setLoad({ state: "missing" });
        else setLoad({ state: "ready", info: data as CheckinInfo });
      })
      .catch(() => alive && setLoad({ state: "error" }));
    return () => {
      alive = false;
    };
  }, [code]);

  const title = load.state === "ready" ? load.info.production : "Audition check-in";
  const theatre = load.state === "ready" ? load.info.theatre : "Audition Room";

  function finish(d: Done) {
    setDone(d);
    window.scrollTo(0, 0);
  }
  function nextPerson() {
    setDone(null);
    setBand(null);
    setSignup(null);
    setFormKey((k) => k + 1);
    window.scrollTo(0, 0);
  }

  return (
    <>
      <header className="top">
        <div className="show">
          <small>{theatre}</small>
          <strong>{title}</strong>
        </div>
      </header>
      <main className="page">
        <div className="narrow">
          {load.state === "loading" && <section className="panel"><p className="lede">Loading check-in…</p></section>}
          {load.state === "error" && (
            <section className="panel">
              <h1 style={{ fontSize: 26 }}>Check-in didn’t load</h1>
              <p className="lede">Check your connection, then reload this page.</p>
            </section>
          )}
          {load.state === "missing" && (
            <section className="panel">
              <h1 style={{ fontSize: 26 }}>That code doesn’t match an audition</h1>
              <p className="lede">Check the code on the audition sign and try again.</p>
              <Link className="btn self-start" href="/">Enter a different code</Link>
            </section>
          )}
          {load.state === "ready" && !load.info.open && (
            <section className="panel">
              <h1 style={{ fontSize: 26 }}>Check-in is closed</h1>
              <p className="lede">Ask someone on the audition team for help.</p>
            </section>
          )}
          {load.state === "ready" && load.info.open && done && <DoneCard done={done} onNext={nextPerson} />}
          {load.state === "ready" && load.info.open && !done && (
            <section className="panel" key={formKey}>
              <h1 style={{ fontSize: 28 }}>Check in for your audition</h1>
              <p className="lede">Tell the pianist what you’re singing and where your cut starts, so your music is ready when you walk in.</p>
              {signup?.entry ? (
                <CheckinFields
                  mode={signup.age_band === "child" ? "parent" : "new"}
                  band={signup.age_band}
                  info={load.info}
                  initial={{ ...signup.entry, note: "" }}
                  lockedName={signup.name}
                  auth={{ code }}
                  submitLabel={signup.age_band === "child" ? `Check ${signup.name} in` : "Check in"}
                  save={async (entry) => {
                    const { data, error } = await supabaseBrowser().rpc("check_in", { code, entry: { ...entry, signup_token: signupToken } });
                    if (error) {
                      const already = error.message.match(/Already checked in as number (\d+)/);
                      if (already) throw new Error(`Already checked in as number ${already[1]}.`);
                      if (/closed|Check the|parent or guardian|Add a/.test(error.message)) throw new Error(`${error.message}.`);
                      throw new Error("Check-in didn’t save. Try again.");
                    }
                    const r = data as { slot: number; token: string };
                    finish({ kind: "performer", name: signup.name, slot: r.slot, token: r.token, emailed: false });
                  }}
                />
              ) : (
                <AgeQuestion value={band} onChange={setBand} />
              )}
              {!signup && band === "child" && <ChildStart code={code} onDone={finish} />}
              {!signup && (band === "teen" || band === "adult") && (
                <CheckinFields
                  mode="new"
                  band={band}
                  info={load.info}
                  auth={{ code }}
                  submitLabel="Check in"
                  save={async (entry) => {
                    const { data, error } = await supabaseBrowser().rpc("check_in", { code, entry });
                    if (error) {
                      const already = error.message.match(/Already checked in as number (\d+)/);
                      if (already) {
                        throw new Error(`You’re already checked in as number ${already[1]}. Use the link you got then to make changes, or ask someone on the audition team.`);
                      }
                      if (error.message.includes("closed")) throw new Error("Check-in for this session just closed.");
                      if (/Check the|parent or guardian|Add a/.test(error.message)) throw new Error(`${error.message}.`);
                      throw new Error("Check-in didn’t save. Try again.");
                    }
                    const r = data as { slot: number; token: string };
                    const name = String(entry.name);
                    finish({ kind: "performer", name, slot: r.slot, token: r.token, emailed: entry.email ? null : false });
                  }}
                />
              )}
            </section>
          )}
        </div>
      </main>
    </>
  );
}

/* ---------- under 13 ---------- */

function ChildStart({ code, onDone }: { code: string; onDone: (d: Done) => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError("");
    const f = new FormData(e.currentTarget);
    const first = String(f.get("first_name") ?? "").trim();
    const parent = String(f.get("parent_email") ?? "").trim();
    if (!first) return setError("Add your first name.");
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(parent)) return setError("Add your parent or guardian’s email address.");
    setBusy(true);
    try {
      const res = await fetch("/api/child-checkin", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ code, first_name: first, parent_email: parent }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        const already = String(body.error ?? "").match(/Already checked in as number (\d+)/);
        throw new Error(already ? `You’re already checked in as number ${already[1]}.` : body.error || "Check-in didn’t save. Try again.");
      }
      onDone({ kind: "child", name: body.name, slot: body.slot, statusToken: body.status_token, emailed: body.emailed, parentLink: body.parent_link });
    } catch (x) {
      setError(x instanceof Error ? x.message : "Check-in didn’t save. Try again.");
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} noValidate className="stack" style={{ gap: 14 }}>
      <div className="note">
        Because you’re under 13, a parent or guardian finishes your check-in. We only need your first name and their email for now.
      </div>
      <div className="field">
        <label htmlFor="ch-first">Your first name</label>
        <input id="ch-first" name="first_name" autoComplete="given-name" maxLength={40} />
      </div>
      <div className="field">
        <label htmlFor="ch-parent">Parent or guardian’s email</label>
        <input id="ch-parent" name="parent_email" type="email" inputMode="email" maxLength={200} />
        <p className="hint">We’ll email them a link to add your song, music and their contact details.</p>
      </div>
      <p className="err" role="alert">{error}</p>
      <button className="btn primary big wide" type="submit" disabled={busy}>{busy ? "One moment…" : "Send to my parent"}</button>
    </form>
  );
}

/* ---------- after checking in ---------- */

function DoneCard({ done, onNext }: { done: Done; onNext: () => void }) {
  const [origin, setOrigin] = useState("");
  const [emailed, setEmailed] = useState<boolean | null>(done.emailed);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- window is only available after mount
    setOrigin(window.location.origin);
    if (done.kind === "performer" && done.emailed === null) {
      fetch("/api/me/email", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ token: done.token }) })
        .then((r) => r.json())
        .then((b) => setEmailed(Boolean(b.sent)))
        .catch(() => setEmailed(false));
    }
  }, [done]);

  if (done.kind === "child") {
    const statusLink = `${origin}/me/${done.statusToken}`;
    return (
      <section className="panel done-card">
        <p className="lede">You’re checked in, {done.name}.</p>
        <div className="slot">{done.slot}</div>
        <p className="lede">Your audition number.</p>
        <div className="banner" style={{ margin: 0, textAlign: "left" }}>
          <strong>Waiting for your parent or guardian.</strong> You’ll be called to sing once they finish your check-in.
        </div>
        {done.emailed ? (
          <p className="lede">We emailed them a link. Ask them to check their inbox now.</p>
        ) : done.parentLink ? (
          <div className="stack" style={{ alignItems: "center", gap: 8 }}>
            <p className="lede">Ask your parent or guardian to scan this with their phone to finish.</p>
            <Qr link={done.parentLink} alt="QR code for your parent or guardian to finish your check-in" />
          </div>
        ) : null}
        {origin && (
          <Link className="btn" href={statusLink} target="_blank">See my place in line</Link>
        )}
        <button className="btn primary big" onClick={onNext}>Check in the next person</button>
      </section>
    );
  }

  const myLink = `${origin}/me/${done.token}`;
  return (
    <section className="panel done-card">
      <p className="lede">You’re checked in, {done.name}.</p>
      <div className="slot">{done.slot}</div>
      <p className="lede">Your audition number. Listen for it in the hallway.</p>
      {origin && (
        <div className="stack" style={{ alignItems: "center", gap: 8 }}>
          <p className="lede" style={{ margin: 0 }}>
            <strong>Follow the line on your phone.</strong> Scan this to see when you’re up, change your song or conflicts, or remove your check-in.
          </p>
          <Qr link={myLink} size={180} alt="QR code for your private check-in page" />
          <a className="btn" href={myLink} target="_blank" rel="noopener">Open my check-in page</a>
          <p className="hint">
            {emailed === true ? "We also emailed you this link." : emailed === null ? "" : "Keep this link to yourself. Anyone with it can change your check-in."}
          </p>
        </div>
      )}
      <button className="btn primary big" onClick={onNext}>Check in the next person</button>
    </section>
  );
}
