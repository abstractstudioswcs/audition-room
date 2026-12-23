"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import QRCode from "qrcode";
import { useEffect, useState } from "react";
import { ProductionFrame, productionTabs } from "@/components/production-frame";
import { isNoteOrEmpty, VOICES } from "@/lib/music";
import { supabaseBrowser } from "@/lib/supabase/client";
import { makeSlots, timeSpan } from "@/lib/days";
import type { Character, Question, QuestionType, Session } from "@/lib/types";
import { useProduction, type ProductionData } from "@/lib/use-production";

export function Setup() {
  const productionId = useParams<{ id: string }>().id;
  const { data, state, live, refresh } = useProduction(productionId);
  return (
    <ProductionFrame data={data} state={state} live={live} tabs={productionTabs()}>
      {(d) => (
        <div className="medium">
          <TitlePanel d={d} onSaved={refresh} />
          <SignupPanel d={d} onSaved={refresh} />
          <SessionsPanel d={d} onSaved={refresh} />
          <CharactersPanel d={d} onSaved={refresh} />
          <QuestionsPanel d={d} onSaved={refresh} />
          <RehearsalPanel d={d} onSaved={refresh} />
        </div>
      )}
    </ProductionFrame>
  );
}

function TitlePanel({ d, onSaved }: { d: ProductionData; onSaved: () => void }) {
  const [title, setTitle] = useState(d.production.title);
  const [msg, setMsg] = useState("");
  const dirty = title.trim() !== d.production.title;
  return (
    <section className="panel">
      <h1 style={{ fontSize: 28 }}>Set up auditions</h1>
      <p className="lede">
        Add the characters you’re casting, then make an audition session. Each session gets its own check-in link for performers.
      </p>
      <form
        className="inline"
        noValidate
        onSubmit={async (e) => {
          e.preventDefault();
          if (!title.trim()) return setMsg("Give the production a name.");
          setMsg("Saving…");
          const { error } = await supabaseBrowser().from("productions").update({ title: title.trim() }).eq("id", d.production.id);
          setMsg(error ? "Not saved. Try again." : "Saved");
          onSaved();
        }}
      >
        <div className="field" style={{ flex: "1 1 260px" }}>
          <label htmlFor="ptitle">Production</label>
          <input id="ptitle" value={title} maxLength={160} onChange={(e) => { setTitle(e.target.value); setMsg(""); }} />
        </div>
        <button className="btn" type="submit" disabled={!dirty} style={{ alignSelf: "flex-end" }}>Rename</button>
        <span className="saved" role="status">{msg}</span>
      </form>
    </section>
  );
}

/* ---------- check-in form: custom questions and parent email ---------- */

type QRow = { id: string; label: string; type: QuestionType; options: string; required: boolean };
const toQRow = (q: Question): QRow => ({ id: q.id, label: q.label, type: q.type, options: q.options.join(", "), required: q.required });
const blankQ = (): QRow => ({ id: crypto.randomUUID().slice(0, 8), label: "", type: "text", options: "", required: false });
const Q_TYPES: [QuestionType, string][] = [["text", "Short answer"], ["yesno", "Yes or no"], ["choice", "Pick one"]];

function QuestionsPanel({ d, onSaved }: { d: ProductionData; onSaved: () => void }) {
  const saved = d.production.questions ?? [];
  const [rows, setRows] = useState<QRow[] | null>(null);
  const [msg, setMsg] = useState("");
  const [error, setError] = useState("");
  const [email, setEmail] = useState<boolean | null>(null);
  const shown = rows ?? saved.map(toQRow);

  useEffect(() => {
    let alive = true;
    fetch("/api/email-status").then((r) => r.json()).then((b) => alive && setEmail(Boolean(b.configured))).catch(() => {});
    return () => {
      alive = false;
    };
  }, []);

  const edit = (id: string, patch: Partial<QRow>) => {
    setRows(shown.map((r) => (r.id === id ? { ...r, ...patch } : r)));
    setMsg("");
  };

  async function save() {
    setError("");
    const keep = shown.filter((r) => r.label.trim());
    const questions: Question[] = keep.map((r) => ({
      id: r.id,
      label: r.label.trim().slice(0, 200),
      type: r.type,
      options: r.type === "choice" ? r.options.split(",").map((o) => o.trim()).filter(Boolean).slice(0, 12) : [],
      required: r.required,
    }));
    const noOptions = questions.find((q) => q.type === "choice" && q.options.length < 2);
    if (noOptions) return setError(`Give “${noOptions.label}” at least two choices, separated by commas.`);
    setMsg("Saving…");
    const { error: err } = await supabaseBrowser().from("productions").update({ questions }).eq("id", d.production.id);
    if (err) {
      setMsg("");
      return setError("Questions didn’t save. Try again.");
    }
    setRows(null);
    setMsg("Saved");
    onSaved();
  }

  return (
    <section className="panel">
      <h2 style={{ fontSize: 22 }}>Check-in form</h2>
      <p className="hint">
        Every performer gives their song, music, characters, conflicts and contact details. Add any extra questions here, like
        “Will you accept any role?” or “Dance experience”.
      </p>
      {email === false && (
        <div className="banner" style={{ margin: 0 }}>
          <strong>Parent emails aren’t set up yet.</strong> Performers under 13 will see a QR code for their parent or guardian to scan
          on the spot instead of getting an email. To send emails, add RESEND_API_KEY and EMAIL_FROM in Vercel.
        </div>
      )}
      <div className="stack" style={{ gap: 10 }}>
        {shown.length === 0 && <p className="lede">No extra questions.</p>}
        {shown.map((r) => (
          <div className="qrow" key={r.id}>
            <div className="field f-q">
              <label htmlFor={`q-${r.id}`}>Question</label>
              <input id={`q-${r.id}`} value={r.label} maxLength={200} onChange={(e) => edit(r.id, { label: e.target.value })} />
            </div>
            <div className="field">
              <label htmlFor={`qt-${r.id}`}>Answer</label>
              <select id={`qt-${r.id}`} value={r.type} onChange={(e) => edit(r.id, { type: e.target.value as QuestionType })}>
                {Q_TYPES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
              </select>
            </div>
            <label className="follow" style={{ padding: 0, alignSelf: "end" }}>
              <input type="checkbox" checked={r.required} onChange={(e) => edit(r.id, { required: e.target.checked })} /> Required
            </label>
            <button className="iconbtn" type="button" aria-label={`Remove ${r.label || "question"}`} style={{ alignSelf: "end" }}
              onClick={() => { setRows(shown.filter((x) => x.id !== r.id)); setMsg(""); }}>
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
                <path d="M6 6l12 12M18 6L6 18" />
              </svg>
            </button>
            {r.type === "choice" && (
              <div className="field f-opts">
                <label htmlFor={`qo-${r.id}`}>Choices, separated by commas</label>
                <input id={`qo-${r.id}`} value={r.options} maxLength={400} placeholder="Small, Medium, Large"
                  onChange={(e) => edit(r.id, { options: e.target.value })} />
              </div>
            )}
          </div>
        ))}
      </div>
      <button className="btn self-start" type="button" onClick={() => setRows([...shown, blankQ()])} disabled={shown.length >= 20}>
        Add a question
      </button>
      <p className="err" role="alert">{error}</p>
      <div className="inline">
        <button className="btn primary big" type="button" onClick={save} disabled={rows === null}>Save questions</button>
        <span className="saved" role="status">{rows !== null && !msg ? "Unsaved changes" : msg}</span>
      </div>
    </section>
  );
}

/* ---------- rehearsal schedule ---------- */

function RehearsalPanel({ d }: { d: ProductionData; onSaved: () => void }) {
  const n = d.events.length;
  return (
    <section className="panel">
      <h2 style={{ fontSize: 22 }}>Rehearsal schedule</h2>
      <p className="hint">
        Build the rehearsal calendar in the Schedule tab. Performers see it at check-in and tap the days they can’t make.
      </p>
      <p>{n ? `${n} ${n === 1 ? "date" : "dates"} on the calendar.` : "No dates on the calendar yet."}</p>
      <Link className="btn primary self-start" href={`/app/p/${d.production.id}/schedule`}>
        {n ? "Open the schedule" : "Build the schedule"}
      </Link>
    </section>
  );
}

/* ---------- characters ---------- */

type Row = Pick<Character, "name" | "voice" | "low_note" | "high_note" | "notes"> & { id: string; isNew?: boolean };

const toRow = (c: Character): Row => ({
  id: c.id, name: c.name, voice: c.voice, low_note: c.low_note, high_note: c.high_note, notes: c.notes,
});
const blankRow = (): Row => ({ id: crypto.randomUUID(), isNew: true, name: "", voice: "", low_note: "", high_note: "", notes: "" });

function CharactersPanel({ d, onSaved }: { d: ProductionData; onSaved: () => void }) {
  const [rows, setRows] = useState<Row[] | null>(null); // null = not edited, show saved data
  const [msg, setMsg] = useState("");
  const [error, setError] = useState("");
  const shown = rows ?? (d.characters.length ? d.characters.map(toRow) : [blankRow()]);

  const edit = (id: string, patch: Partial<Row>) => {
    setRows(shown.map((r) => (r.id === id ? { ...r, ...patch } : r)));
    setMsg("");
  };

  async function save() {
    setError("");
    const keep = shown.filter((r) => r.name.trim());
    const bad = keep.find((r) => !isNoteOrEmpty(r.low_note) || !isNoteOrEmpty(r.high_note));
    if (bad) return setError(`Check the range for ${bad.name}. Use note names like G3 or Bb4.`);
    setMsg("Saving…");
    const sb = supabaseBrowser();
    const removed = d.characters.filter((c) => !keep.some((r) => r.id === c.id));
    const results = await Promise.all([
      ...removed.map((c) => sb.from("characters").delete().eq("id", c.id)),
      ...keep.map((r, i) => {
        const fields = {
          name: r.name.trim(), voice: r.voice, low_note: r.low_note.trim(), high_note: r.high_note.trim(), notes: r.notes.trim(), sort: i,
        };
        return r.isNew
          ? sb.from("characters").insert({ id: r.id, production_id: d.production.id, ...fields })
          : sb.from("characters").update(fields).eq("id", r.id);
      }),
    ]);
    if (results.some((x) => x.error)) {
      setMsg("");
      return setError("Some changes didn’t save. Check your connection and save again.");
    }
    setRows(null);
    setMsg("Saved");
    onSaved();
  }

  return (
    <section className="panel">
      <h2 style={{ fontSize: 22 }}>Characters</h2>
      <p className="hint">
        Note names use middle C = C4. Fill in only what matters: a top note alone works, like “Tenor, up to G4”.
      </p>
      <div className="stack" style={{ gap: 10 }}>
        {shown.map((r) => (
          <div className="rolerow" key={r.id}>
            <div className="field f-name">
              <label htmlFor={`n-${r.id}`}>Character</label>
              <input id={`n-${r.id}`} value={r.name} maxLength={80} onChange={(e) => edit(r.id, { name: e.target.value })} />
            </div>
            <div className="field">
              <label htmlFor={`v-${r.id}`}>Voice type</label>
              <select id={`v-${r.id}`} value={r.voice} onChange={(e) => edit(r.id, { voice: e.target.value })}>
                <option value="">Any</option>
                {VOICES.map((v) => <option key={v}>{v}</option>)}
              </select>
            </div>
            <div className="field">
              <label htmlFor={`l-${r.id}`}>Lowest note</label>
              <input id={`l-${r.id}`} className="mono" placeholder="optional" value={r.low_note} maxLength={4}
                onChange={(e) => edit(r.id, { low_note: e.target.value })} />
            </div>
            <div className="field">
              <label htmlFor={`h-${r.id}`}>Top note</label>
              <input id={`h-${r.id}`} className="mono" placeholder="G4" value={r.high_note} maxLength={4}
                onChange={(e) => edit(r.id, { high_note: e.target.value })} />
            </div>
            <button className="iconbtn" type="button" aria-label={`Remove ${r.name || "character"}`}
              onClick={() => { setRows(shown.filter((x) => x.id !== r.id)); setMsg(""); }}>
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
                <path d="M6 6l12 12M18 6L6 18" />
              </svg>
            </button>
            <div className="field f-notes">
              <label htmlFor={`t-${r.id}`}>What you need (optional)</label>
              <input id={`t-${r.id}`} placeholder="Comic timing, strong mover, falsetto ok" value={r.notes} maxLength={300}
                onChange={(e) => edit(r.id, { notes: e.target.value })} />
            </div>
          </div>
        ))}
      </div>
      <button className="btn self-start" type="button" onClick={() => setRows([...shown, blankRow()])}>Add a character</button>
      <p className="err" role="alert">{error}</p>
      <div className="inline">
        <button className="btn primary big" type="button" onClick={save} disabled={rows === null}>Save characters</button>
        <span className="saved" role="status">{rows !== null && !msg ? "Unsaved changes" : msg}</span>
      </div>
    </section>
  );
}

/* ---------- sessions ---------- */

function SessionsPanel({ d, onSaved }: { d: ProductionData; onSaved: () => void }) {
  const [name, setName] = useState("");
  const [error, setError] = useState("");
  return (
    <section className="panel">
      <h2 style={{ fontSize: 22 }}>Audition days</h2>
      <p className="hint">
        One per day or room, such as “Saturday” or “Callbacks”. Add the date, time and place so performers can pick it when they
        sign up. Casting is shared across all of them.
      </p>
      {d.sessions.length === 0 && <p className="lede">No sessions yet. Make one to get a check-in link.</p>}
      <div>
        {d.sessions.map((s) => (
          <SessionRow key={s.id} s={s} count={d.auditioners.filter((a) => a.session_id === s.id).length} d={d} onSaved={onSaved} />
        ))}
      </div>
      <form
        className="inline"
        noValidate
        onSubmit={async (e) => {
          e.preventDefault();
          setError("");
          const n = name.trim() || (d.sessions.length ? `Session ${d.sessions.length + 1}` : "Auditions");
          const { error: err } = await supabaseBrowser().from("sessions").insert({ production_id: d.production.id, name: n });
          if (err) return setError("The session didn’t save. Try again.");
          setName("");
          onSaved();
        }}
      >
        <div className="field" style={{ flex: "1 1 220px" }}>
          <label htmlFor="sname">New audition day</label>
          <input id="sname" placeholder="Saturday" value={name} maxLength={80} onChange={(e) => setName(e.target.value)} />
        </div>
        <button className="btn primary" type="submit" style={{ alignSelf: "flex-end" }}>Add day</button>
      </form>
      <p className="err" role="alert">{error}</p>
    </section>
  );
}

function SessionRow({ s, count, d, onSaved }: { s: Session; count: number; d: ProductionData; onSaved: () => void }) {
  const [origin, setOrigin] = useState("");
  const [qr, setQr] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [armed, setArmed] = useState(false);
  const [msg, setMsg] = useState("");

  // eslint-disable-next-line react-hooks/set-state-in-effect -- window is only available after mount
  useEffect(() => setOrigin(window.location.origin), []);
  const link = `${origin}/c/${s.checkin_code}`;

  async function clearSession() {
    if (!armed) {
      setArmed(true);
      setTimeout(() => setArmed(false), 4000);
      return;
    }
    setArmed(false);
    setMsg("Clearing…");
    const sb = supabaseBrowser();
    const paths = d.auditioners.filter((a) => a.session_id === s.id).flatMap((a) => [...a.files.map((f) => f.path), a.headshot_path].filter(Boolean));
    if (paths.length) await sb.storage.from("music").remove(paths);
    const { error } = await sb.from("auditioners").delete().eq("session_id", s.id);
    setMsg(error ? "Not cleared. Try again." : "Cleared");
    onSaved();
  }

  return (
    <div className="sessrow">
      <div className="spread">
        <h3 style={{ fontSize: 20 }}>{s.name}</h3>
        <span className="hint">
          {count === 1 ? "1 check-in" : `${count} check-ins`}
          {d.signupDays.some((x) => x.session_id === s.id) ? ` · ${d.signupDays.filter((x) => x.session_id === s.id).length} signed up` : ""}
        </span>
      </div>
      <DayDetails s={s} d={d} onSaved={onSaved} />
      <div className="inline">
        <Link className="btn primary" href={`/app/s/${s.id}`}>Open session</Link>
        <button className="btn" type="button" onClick={async () => {
          try { await navigator.clipboard.writeText(link); setCopied(true); setTimeout(() => setCopied(false), 2000); } catch { setCopied(false); }
        }}>{copied ? "Link copied" : "Copy check-in link"}</button>
        <button className="btn" type="button" aria-expanded={!!qr} onClick={async () => {
          if (qr) return setQr(null);
          setQr(await QRCode.toDataURL(link, { margin: 1, width: 440 }));
        }}>{qr ? "Hide QR code" : "Show QR code"}</button>
        <Link className="btn" href={`/app/s/${s.id}/poster`}>Print poster</Link>
        <Link className="btn" href={`/app/s/${s.id}/screen`}>Hallway screen</Link>
      </div>
      <p className="hint">
        Check-in link: <a href={link} target="_blank" rel="noopener">{link || `/c/${s.checkin_code}`}</a> · code{" "}
        <span className="code" style={{ fontSize: 15, color: "var(--ink)" }}>{s.checkin_code}</span>
      </p>
      {qr && (
        <div className="stack" style={{ gap: 8 }}>
          {/* eslint-disable-next-line @next/next/no-img-element -- generated data URL */}
          <img className="qr" src={qr} alt={`QR code for the ${s.name} check-in link`} />
          <p className="hint">Print or screenshot this for the hallway. Performers scan it to check in.</p>
        </div>
      )}
      <div className="inline">
        <label className="follow" style={{ padding: 0 }}>
          <input
            type="checkbox"
            checked={s.checkin_open}
            onChange={async (e) => {
              await supabaseBrowser().from("sessions").update({ checkin_open: e.target.checked }).eq("id", s.id);
              onSaved();
            }}
          />
          Check-in is open
        </label>
        <button className="btn danger small" type="button" onClick={clearSession} disabled={count === 0}>
          {armed ? "Tap again to delete every check-in" : "Clear check-ins"}
        </button>
        <span className="saved" role="status">{msg}</span>
      </div>
    </div>
  );
}

/* ---------- sign up ahead ---------- */

function SignupPanel({ d, onSaved }: { d: ProductionData; onSaved: () => void }) {
  const p = d.production;
  const [origin, setOrigin] = useState("");
  const [note, setNote] = useState<string | null>(null);
  const [qr, setQr] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [msg, setMsg] = useState("");
  // eslint-disable-next-line react-hooks/set-state-in-effect -- window is only available after mount
  useEffect(() => setOrigin(window.location.origin), []);
  if (!p.signup_code) {
    return (
      <section className="panel">
        <h2 style={{ fontSize: 22 }}>Sign up ahead</h2>
        <p className="hint">Run the sign-up update in Supabase to turn this on.</p>
      </section>
    );
  }
  const link = `${origin}/r/${p.signup_code}`;
  const undated = d.sessions.filter((s) => !s.date).length;

  async function setOpen(open: boolean) {
    const { error } = await supabaseBrowser().from("productions").update({ signup_open: open }).eq("id", p.id);
    setMsg(error ? "That didn’t save. Try again." : "");
    onSaved();
  }

  return (
    <section className="panel">
      <div className="spread">
        <h2 style={{ fontSize: 22 }}>Sign up ahead</h2>
        <Link className="btn small" href={`/app/p/${p.id}/signups`}>See sign-ups ({d.signups.length})</Link>
      </div>
      <p className="hint">
        Post this link on Facebook or your website. Performers pick the audition days they’re coming and the parts they’re interested
        in, get a reminder email the day before, and check in with one tap on the day.
      </p>
      <label className="follow" style={{ padding: 0 }}>
        <input type="checkbox" checked={p.signup_open} onChange={(e) => setOpen(e.target.checked)} /> Sign-up is open
      </label>
      {p.signup_open && undated > 0 && (
        <div className="banner" style={{ margin: 0 }}>
          {undated === 1 ? "One audition day has" : `${undated} audition days have`} no date yet. Add dates below so performers know when to come.
        </div>
      )}
      <div className="inline">
        <button className="btn" type="button" onClick={async () => {
          try { await navigator.clipboard.writeText(link); setCopied(true); setTimeout(() => setCopied(false), 2000); } catch { setCopied(false); }
        }}>{copied ? "Link copied" : "Copy sign-up link"}</button>
        <button className="btn" type="button" aria-expanded={!!qr} onClick={async () => {
          if (qr) return setQr(null);
          setQr(await QRCode.toDataURL(link, { margin: 1, width: 440 }));
        }}>{qr ? "Hide QR code" : "Show QR code"}</button>
        <a className="btn" href={link} target="_blank" rel="noopener">Preview</a>
      </div>
      <p className="hint">Sign-up link: <a href={link} target="_blank" rel="noopener">{link}</a></p>
      {/* eslint-disable-next-line @next/next/no-img-element -- generated data URL */}
      {qr && <img className="qr" src={qr} alt="QR code for the sign-up link" />}
      <div className="field">
        <label htmlFor="su-note">Message on the sign-up page (optional)</label>
        <textarea id="su-note" rows={3} maxLength={1000} value={note ?? p.signup_note}
          placeholder="Prepare 32 bars of a song in the style of the show. Wear clothes you can move in."
          onChange={(e) => { setNote(e.target.value); setMsg(""); }} />
      </div>
      <div className="inline">
        <button className="btn primary" type="button" disabled={note === null} onClick={async () => {
          const { error } = await supabaseBrowser().from("productions").update({ signup_note: (note ?? "").trim() }).eq("id", p.id);
          setMsg(error ? "That didn’t save. Try again." : "Saved");
          if (!error) setNote(null);
          onSaved();
        }}>Save message</button>
        <span className="saved" role="status">{note !== null && !msg ? "Unsaved changes" : msg}</span>
      </div>
    </section>
  );
}

/** Date, time, place and optional time slots for one audition day. */
function DayDetails({ s, d, onSaved }: { s: Session; d: ProductionData; onSaved: () => void }) {
  const [form, setForm] = useState<{ date: string; start_time: string; end_time: string; location: string } | null>(null);
  const [msg, setMsg] = useState("");
  const [every, setEvery] = useState("15");
  const [one, setOne] = useState("");
  const slots = d.slots.filter((x) => x.session_id === s.id);
  const [showSlots, setShowSlots] = useState(slots.length > 0);
  const shown = form ?? { date: s.date ?? "", start_time: s.start_time ?? "", end_time: s.end_time ?? "", location: s.location ?? "" };
  const edit = (patch: Partial<typeof shown>) => { setForm({ ...shown, ...patch }); setMsg(""); };
  const sb = supabaseBrowser();

  async function saveDay() {
    if (shown.start_time && shown.end_time && shown.end_time <= shown.start_time) return setMsg("End time needs to be after the start time.");
    const { error } = await sb.from("sessions").update({
      date: shown.date || null, start_time: shown.start_time, end_time: shown.end_time, location: shown.location.trim().slice(0, 200),
    }).eq("id", s.id);
    setMsg(error ? "That didn’t save. Try again." : "Saved");
    if (!error) setForm(null);
    onSaved();
  }
  async function addSlots(list: { start_time: string; end_time: string }[]) {
    const fresh = list.filter((x) => !slots.some((y) => y.start_time === x.start_time));
    if (!fresh.length) return setMsg("Those time slots are already there.");
    const { error } = await sb.from("audition_slots").insert(fresh.map((x) => ({ session_id: s.id, ...x })));
    setMsg(error ? "Time slots didn’t save. Try again." : `Added ${fresh.length} time slot${fresh.length === 1 ? "" : "s"}`);
    onSaved();
  }

  return (
    <div className="stack" style={{ gap: 10 }}>
      <div className="row4">
        <div className="field">
          <label htmlFor={`sd-date-${s.id}`}>Date</label>
          <input id={`sd-date-${s.id}`} type="date" value={shown.date} onChange={(e) => edit({ date: e.target.value })} />
        </div>
        <div className="field">
          <label htmlFor={`sd-start-${s.id}`}>Starts</label>
          <input id={`sd-start-${s.id}`} type="time" value={shown.start_time} onChange={(e) => edit({ start_time: e.target.value })} />
        </div>
        <div className="field">
          <label htmlFor={`sd-end-${s.id}`}>Ends</label>
          <input id={`sd-end-${s.id}`} type="time" value={shown.end_time} onChange={(e) => edit({ end_time: e.target.value })} />
        </div>
        <div className="field">
          <label htmlFor={`sd-loc-${s.id}`}>Where</label>
          <input id={`sd-loc-${s.id}`} value={shown.location} maxLength={200} placeholder="Main stage" onChange={(e) => edit({ location: e.target.value })} />
        </div>
      </div>
      <div className="inline">
        <button className="btn small" type="button" onClick={saveDay} disabled={form === null}>Save day details</button>
        <label className="follow" style={{ padding: 0 }}>
          <input type="checkbox" checked={showSlots} onChange={(e) => setShowSlots(e.target.checked)} /> Use time slots
        </label>
        <span className="saved" role="status">{form !== null && !msg ? "Unsaved changes" : msg}</span>
      </div>
      {showSlots && (
        <div className="optional-box">
          <p className="hint">Optional. Performers can pick a slot when they sign up, or choose “Any time”.</p>
          <div className="inline">
            <div className="field" style={{ width: 140 }}>
              <label htmlFor={`sl-every-${s.id}`}>Every</label>
              <select id={`sl-every-${s.id}`} value={every} onChange={(e) => setEvery(e.target.value)}>
                {["5", "10", "15", "20", "30", "45", "60"].map((m) => <option key={m} value={m}>{m} minutes</option>)}
              </select>
            </div>
            <button className="btn small" type="button" style={{ alignSelf: "flex-end" }} disabled={!s.start_time || !s.end_time}
              onClick={() => addSlots(makeSlots(s.start_time, s.end_time, Number(every)))}>
              Fill the day with slots
            </button>
            <div className="field" style={{ width: 140 }}>
              <label htmlFor={`sl-one-${s.id}`}>Or add one at</label>
              <input id={`sl-one-${s.id}`} type="time" value={one} onChange={(e) => setOne(e.target.value)} />
            </div>
            <button className="btn small" type="button" style={{ alignSelf: "flex-end" }} disabled={!one}
              onClick={() => { addSlots([{ start_time: one, end_time: "" }]); setOne(""); }}>Add slot</button>
          </div>
          {!s.start_time || !s.end_time ? <p className="hint">Save a start and end time to fill the day automatically.</p> : null}
          {slots.length > 0 && (
            <div className="chips">
              {slots.map((sl) => {
                const taken = d.signupDays.filter((x) => x.slot_id === sl.id).length;
                return (
                  <span key={sl.id} className="chip" style={{ cursor: "default" }}>
                    {timeSpan(sl.start_time, sl.end_time)}{taken ? ` · ${taken}` : ""}
                    <button type="button" className="linkbtn" style={{ minHeight: 0 }} aria-label={`Remove the ${timeSpan(sl.start_time, sl.end_time)} slot`}
                      onClick={async () => { await sb.from("audition_slots").delete().eq("id", sl.id); onSaved(); }}>✕</button>
                  </span>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
