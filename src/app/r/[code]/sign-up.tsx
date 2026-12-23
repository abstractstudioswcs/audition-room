"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";
import { AgeQuestion, CheckinFields } from "@/components/checkin-form";
import { Qr } from "@/components/qr";
import { StageDoodle } from "@/components/stage-doodle";
import { supabaseBrowser } from "@/lib/supabase/client";
import type { AgeBand, SignupInfo } from "@/lib/types";

type Load = { state: "loading" } | { state: "missing" } | { state: "error" } | { state: "ready"; info: SignupInfo };
type Done =
  | { kind: "performer"; name: string; token: string; emailed: boolean | null }
  | { kind: "child"; name: string; statusToken: string; emailed: boolean; parentLink: string | null };

/** Sign up ahead: pick audition days and parts before the day. */
export function SignUp() {
  const code = decodeURIComponent(useParams<{ code: string }>().code ?? "");
  const [load, setLoad] = useState<Load>({ state: "loading" });
  const [band, setBand] = useState<AgeBand | null>(null);
  const [done, setDone] = useState<Done | null>(null);

  useEffect(() => {
    let alive = true;
    Promise.resolve()
      .then(() => supabaseBrowser().rpc("signup_info", { code }))
      .then(({ data, error }) => {
        if (!alive) return;
        if (error) setLoad({ state: "error" });
        else if (!data) setLoad({ state: "missing" });
        else setLoad({ state: "ready", info: data as SignupInfo });
      })
      .catch(() => alive && setLoad({ state: "error" }));
    return () => {
      alive = false;
    };
  }, [code]);

  const info = load.state === "ready" ? load.info : null;
  const finish = (d: Done) => {
    setDone(d);
    window.scrollTo(0, 0);
  };

  return (
    <>
      <header className="top">
        <div className="show">
          <small>{info?.theatre ?? "Audition Room"}</small>
          <strong>{info?.production ?? "Audition sign-up"}</strong>
        </div>
      </header>
      <main className="page">
        <div className="narrow">
          {load.state === "loading" && <section className="panel"><p className="lede">Loading…</p></section>}
          {load.state === "error" && (
            <section className="panel">
              <h1 style={{ fontSize: 26 }}>Sign-up didn’t load</h1>
              <p className="lede">Check your connection, then reload this page.</p>
            </section>
          )}
          {load.state === "missing" && (
            <section className="panel">
              <h1 style={{ fontSize: 26 }}>That link doesn’t match an audition</h1>
              <p className="lede">Check the link from the theatre and try again.</p>
              <Link className="btn self-start" href="/">Go to Audition Room</Link>
            </section>
          )}
          {info && !info.open && (
            <section className="panel">
              <h1 style={{ fontSize: 26 }}>Sign-up is closed</h1>
              <p className="lede">You can still come to auditions and check in when you arrive.</p>
            </section>
          )}
          {info && info.open && done && <DoneCard done={done} />}
          {info && info.open && !done && (
            <section className="panel">
              <StageDoodle width={180} />
              <h1 style={{ fontSize: 30 }}>Sign up to audition for {info.production}</h1>
              <p className="lede">
                Tell {info.theatre} which days you’re coming and what parts you’re interested in. On the day, you’ll check in with one tap.
              </p>
              {info.note && <div className="note" style={{ whiteSpace: "pre-wrap" }}>{info.note}</div>}
              <AgeQuestion value={band} onChange={setBand} signup />
              {band === "child" && <ChildStart code={code} onDone={finish} />}
              {(band === "teen" || band === "adult") && (
                <CheckinFields
                  kind="signup"
                  mode="new"
                  band={band}
                  info={info}
                  submitLabel="Sign up"
                  save={async (entry) => {
                    const { data, error } = await supabaseBrowser().rpc("sign_up", { code, entry });
                    if (error) {
                      if (error.message.includes("Already signed up")) {
                        throw new Error("You’re already signed up. Use the link from your sign-up email to make changes, or ask the theatre.");
                      }
                      if (/closed|Pick at least|isn't part|Check the|parent or guardian|Add your/.test(error.message)) throw new Error(`${error.message}.`);
                      throw new Error("Sign-up didn’t save. Try again.");
                    }
                    const token = (data as { token: string }).token;
                    finish({ kind: "performer", name: String(entry.name), token, emailed: entry.email || entry.guardian_email ? null : false });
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
      const res = await fetch("/api/child-signup", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ code, first_name: first, parent_email: parent }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error || "Sign-up didn’t save. Try again.");
      onDone({ kind: "child", name: body.name, statusToken: body.status_token, emailed: body.emailed, parentLink: body.parent_link });
    } catch (x) {
      setError(x instanceof Error ? x.message : "Sign-up didn’t save. Try again.");
      setBusy(false);
    }
  }
  return (
    <form onSubmit={submit} noValidate className="stack" style={{ gap: 14 }}>
      <div className="note">Because you’re under 13, a parent or guardian finishes signing you up. We only need your first name and their email for now.</div>
      <div className="field">
        <label htmlFor="cs-first">Your first name</label>
        <input id="cs-first" name="first_name" autoComplete="given-name" maxLength={40} />
      </div>
      <div className="field">
        <label htmlFor="cs-parent">Parent or guardian’s email</label>
        <input id="cs-parent" name="parent_email" type="email" inputMode="email" maxLength={200} />
        <p className="hint">We’ll email them a link to pick audition days and add their contact details.</p>
      </div>
      <p className="err" role="alert">{error}</p>
      <button className="btn primary big wide" type="submit" disabled={busy}>{busy ? "One moment…" : "Send to my parent"}</button>
    </form>
  );
}

function DoneCard({ done }: { done: Done }) {
  const [origin, setOrigin] = useState("");
  const [emailed, setEmailed] = useState<boolean | null>(done.emailed);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- window is only available after mount
    setOrigin(window.location.origin);
    if (done.kind === "performer" && done.emailed === null) {
      fetch("/api/signup/email", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ token: done.token }) })
        .then((r) => r.json())
        .then((b) => setEmailed(Boolean(b.sent)))
        .catch(() => setEmailed(false));
    }
  }, [done]);

  if (done.kind === "child") {
    return (
      <section className="panel done-card">
        <h1 style={{ fontSize: 28 }}>Almost there, {done.name}</h1>
        <p className="lede">A parent or guardian needs to finish signing you up.</p>
        {done.emailed ? (
          <p className="lede">We emailed them a link. Ask them to check their inbox.</p>
        ) : done.parentLink ? (
          <div className="stack" style={{ alignItems: "center", gap: 8 }}>
            <p className="lede">Ask your parent or guardian to scan this with their phone to finish.</p>
            <Qr link={done.parentLink} alt="QR code for your parent or guardian to finish signing you up" />
          </div>
        ) : null}
        {origin && <a className="btn" href={`${origin}/r/me/${done.statusToken}`}>See my sign-up</a>}
      </section>
    );
  }
  const link = `${origin}/r/me/${done.token}`;
  return (
    <section className="panel done-card">
      <h1 style={{ fontSize: 30 }}>You’re signed up, {done.name}</h1>
      <p className="lede">On audition day, open your sign-up page and tap “Check in now”. Your details will already be filled in.</p>
      {origin && (
        <div className="stack" style={{ alignItems: "center", gap: 10 }}>
          <Qr link={link} size={180} alt="QR code for your sign-up page" />
          <a className="btn primary big" href={link}>Open my sign-up page</a>
          <p className="hint">
            {emailed === true ? "We also emailed you this link." : emailed === null ? "" : "Bookmark it. Anyone with this link can change your sign-up."}
          </p>
        </div>
      )}
    </section>
  );
}
