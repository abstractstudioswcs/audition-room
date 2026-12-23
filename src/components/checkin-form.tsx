"use client";

import { useState, type FormEvent } from "react";
import { Calendar } from "@/components/calendar";
import { eventName, eventTime, initialMonth } from "@/lib/calendar";
import { formatDay } from "@/lib/conflicts";
import { dayDetails, dayTitle, timeSpan } from "@/lib/days";
import { supabaseBrowser } from "@/lib/supabase/client";
import {
  AUDIO_TYPES,
  maxBytesFor,
  normalizeType,
  MAX_FILES,
  SHEET_TYPES,
  type AgeBand,
  type AuditionDay,
  type Auditioner,
  type CheckinInfo,
  type MusicFile,
  type MusicType,
  type Question,
} from "@/lib/types";

const SHEET_ACCEPT = "application/pdf,image/*";
const TRACK_ACCEPT = "audio/*,.mp3,.m4a,.wav,.aac";
const PHOTO_TYPES = ["image/jpeg", "image/png", "image/webp", "image/heic"];
const looksLikeEmail = (e: string) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e);

/** new: a performer checking in. edit: changing it later from their link. parent: a parent finishing an under-13's check-in. */
export type FormMode = "new" | "edit" | "parent";

/** Everything the form sends to check_in() or update_my_checkin(). */
export type Entry = Record<string, unknown>;

/* ---------- age question ---------- */

export const AGE_OPTIONS: [AgeBand, string][] = [
  ["child", "Under 13"],
  ["teen", "13 to 17"],
  ["adult", "18 or older"],
];

export function AgeQuestion({ value, onChange, signup = false }: { value: AgeBand | null; onChange: (v: AgeBand) => void; signup?: boolean }) {
  return (
    <fieldset>
      <legend>How old are you?</legend>
      <div className="seg three">
        {AGE_OPTIONS.map(([v, label]) => (
          <label key={v}>
            <input type="radio" name="age_band" value={v} checked={value === v} onChange={() => onChange(v)} />
            {label}
          </label>
        ))}
      </div>
      <p className="hint">We ask so we only collect what we need. Under 13, a parent or guardian {signup ? "finishes signing you up" : "finishes your check-in"}.</p>
    </fieldset>
  );
}

/* ---------- uploads ---------- */

/** Uploads files through one-time links, using the check-in code or a private edit link. */
async function upload(
  auth: { code?: string; token?: string },
  files: File[],
  progress: (msg: string) => void,
): Promise<{ path: string; name: string; type: string }[]> {
  if (!files.length) return [];
  progress("Preparing upload…");
  const typeOf = (x: File) => normalizeType(x.name, x.type);
  const res = await fetch("/api/uploads", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ ...auth, files: files.map((x) => ({ name: x.name, type: typeOf(x), size: x.size })) }),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error || "Uploads aren’t available right now.");
  const slots = body.uploads as { path: string; token: string; name: string; type: string }[];
  const storage = supabaseBrowser().storage.from("music");
  for (let i = 0; i < slots.length; i++) {
    progress(`Uploading ${i + 1} of ${slots.length}…`);
    const { error } = await storage.uploadToSignedUrl(slots[i].path, slots[i].token, files[i], { contentType: slots[i].type });
    if (error) throw new Error(`${files[i].name} didn’t upload. Check your connection and try again.`);
  }
  return slots.map(({ path, name, type }) => ({ path, name, type }));
}

/* ---------- the form ---------- */

/** What the form needs to know about the show. */
export type FormInfo = Pick<CheckinInfo, "theatre" | "characters" | "events" | "questions" | "rehearsal_info"> & { days?: AuditionDay[] };

export function CheckinFields({
  mode,
  band,
  info,
  initial,
  auth = {},
  submitLabel,
  save,
  kind = "checkin",
  lockedName,
  initialDays,
}: {
  mode: FormMode;
  band: AgeBand;
  info: FormInfo;
  initial?: Partial<Auditioner> | null;
  auth?: { code?: string; token?: string };
  submitLabel: string;
  /** checkin: the full audition-day form. signup: days, parts and contact, no music. */
  kind?: "checkin" | "signup";
  /** Name from a sign-up; shown instead of the name field. */
  lockedName?: string;
  /** Days already picked on a sign-up. */
  initialDays?: { session_id: string; slot_id: string | null }[];
  /** Saves the entry. Throw an Error with a message the performer can act on. */
  save: (entry: Entry) => Promise<void>;
}) {
  const startType: MusicType = initial?.music_type && initial.music_type !== "pending" ? initial.music_type : "sheet";
  const [musicType, setMusicType] = useState<MusicType>(startType);
  const [files, setFiles] = useState<File[]>([]);
  const [kept, setKept] = useState<MusicFile[]>(initial?.files ?? []);
  const [headshot, setHeadshot] = useState<File | null>(null);
  const [keptHeadshot, setKeptHeadshot] = useState(initial?.headshot_path ?? "");
  const [chars, setChars] = useState<string[]>(initial?.character_ids ?? []);
  const [conflicts, setConflicts] = useState<ConflictRow[]>(() => (initial?.conflicts ?? []).map(toRow));
  const [noConflicts, setNoConflicts] = useState(initial?.no_conflicts ?? false);
  const [answers, setAnswers] = useState<Record<string, string>>(initial?.answers ?? {});
  const [days, setDays] = useState<Record<string, string>>(() =>
    Object.fromEntries((initialDays ?? []).map((d) => [d.session_id, d.slot_id ?? ""])),
  );
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState("");
  const questions = info.questions ?? [];
  const signup = kind === "signup";
  const child = band === "child";
  const who = child ? initial?.name ?? "your child" : "you";

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError("");
    const f = new FormData(e.currentTarget);
    const val = (k: string) => String(f.get(k) ?? "").trim();
    const name = lockedName ?? (mode === "new" ? val("name") : initial?.name ?? "");
    const song = val("song");
    const email = val("email"), phone = val("phone");
    const gName = val("guardian_name"), gEmail = val("guardian_email"), gPhone = val("guardian_phone");

    // Musical details are optional and never block a check-in.
    if (signup) {
      if (!name) return setError("Add your name.");
      if (Object.keys(days).length === 0) return setError("Pick at least one audition day.");
    } else if (!name || !song) {
      return setError(mode === "new" && !lockedName ? "Add your name and song title to check in." : "Add a song title.");
    }
    if (band === "adult" && !email && !phone) return setError("Add an email or phone number so the team can reach you about callbacks.");
    if (email && !looksLikeEmail(email)) return setError("Check your email address.");
    if (band !== "adult" && !gName) return setError("Add a parent or guardian’s name.");
    if (band !== "adult" && !gEmail && !gPhone) return setError("Add a parent or guardian’s email or phone number.");
    if (gEmail && !looksLikeEmail(gEmail)) return setError("Check the parent or guardian email.");
    const missingAnswer = questions.find((q) => q.required && !(answers[q.id] ?? "").trim());
    if (missingAnswer) return setError(`Answer “${missingAnswer.label}”.`);
    const halfDone = conflicts.find((c) => !c.date && (c.start || c.end || c.note));
    if (halfDone) return setError("Pick a date for each conflict, or remove the ones you don’t need.");

    const uploadsMusic = musicType === "sheet" || musicType === "track";
    const uploading = uploadsMusic ? files : [];
    const keeping = uploadsMusic && files.length === 0 ? kept.filter((k) => (musicType === "track") === k.type.startsWith("audio/")) : [];
    if (uploading.length > MAX_FILES) return setError(`Upload ${MAX_FILES} files or fewer.`);
    const allowed = musicType === "track" ? AUDIO_TYPES : SHEET_TYPES;
    const typeOf = (x: File) => normalizeType(x.name, x.type);
    const bad = uploading.find((x) => !allowed.includes(typeOf(x)));
    if (bad) return setError(musicType === "track" ? `${bad.name} isn’t an audio file. Use MP3, M4A or WAV.` : `${bad.name} isn’t a PDF or photo.`);
    const big = uploading.find((x) => x.size > maxBytesFor(typeOf(x)));
    if (big) return setError(`${big.name} is over ${maxBytesFor(typeOf(big)) / 1024 / 1024} MB.${typeOf(big) === "audio/wav" ? " Trim the WAV to your cut, or export it as MP3." : ""}`);
    if (headshot && !PHOTO_TYPES.includes(typeOf(headshot))) return setError("The headshot needs to be a photo (JPEG or PNG).");
    if (headshot && headshot.size > maxBytesFor(typeOf(headshot))) return setError("The headshot is over 20 MB. Try a smaller photo.");
    const link = val("track_link");
    if (musicType === "link" && link && !/^https?:\/\//i.test(link)) return setError("Track links start with https://");

    const common = {
      age_band: band,
      name,
      character_ids: chars,
      conflicts: conflicts
        .filter((c) => c.date)
        .map((c) => ({ date: c.date, start: c.allDay ? "" : c.start, end: c.allDay ? "" : c.end, note: c.note.trim() })),
      conflict_notes: val("conflict_notes"),
      no_conflicts: noConflicts && conflicts.every((c) => !c.date),
      email: child ? "" : email,
      phone: child ? "" : phone,
      guardian_name: gName,
      guardian_email: gEmail,
      guardian_phone: gPhone,
      consent_keep: f.get("consent_keep") === "on",
      consent_contact: f.get("consent_contact") === "on",
      answers,
    };

    if (signup) {
      try {
        setBusy(mode === "new" ? "Signing up…" : "Saving…");
        await save({ ...common, note: val("signup_note"), days: Object.entries(days).map(([session_id, slot]) => ({ session_id, slot_id: slot || null })) });
        setBusy(null);
      } catch (x) {
        setError(x instanceof Error ? x.message : "That didn’t save. Try again.");
        setBusy(null);
      }
      return;
    }

    try {
      // The headshot goes up first, then the music, all through one-time upload links.
      const all = headshot ? [headshot, ...uploading] : uploading;
      const stored = await upload(auth, all, setBusy);
      const headshotPath = headshot ? stored.shift()!.path : keptHeadshot;
      setBusy(mode === "new" ? "Checking in…" : "Saving…");
      await save({
        ...common,
        song,
        show: val("show"),
        music_type: musicType,
        files: uploading.length ? stored : keeping,
        track_link: musicType === "link" ? link : "",
        cut_start: val("cut_start"),
        cut_end: val("cut_end"),
        song_key: val("song_key"),
        first_note: val("first_note"),
        tempo: val("tempo"),
        note: val("note"),
        headshot_path: headshotPath,
      });
      setBusy(null);
    } catch (x) {
      setError(x instanceof Error ? x.message : "That didn’t save. Try again.");
      setBusy(null);
    }
  }

  const needsUpload = musicType === "sheet" || musicType === "track";
  const keptOfType = kept.filter((k) => (musicType === "track") === k.type.startsWith("audio/"));
  const theatre = info.theatre || "the theatre";

  return (
    <form onSubmit={submit} noValidate className="stack" style={{ gap: 14 }}>
      {lockedName ? (
        <div className="note">
          {child ? `Checking in ${lockedName}` : `Checking in as ${lockedName}`}. Your details from signing up are filled in below.
          {child ? "" : " Add your song and music."}
        </div>
      ) : mode === "new" ? (
        <div className="field">
          <label htmlFor="ci-name">Your name</label>
          <input id="ci-name" name="name" autoComplete="name" required maxLength={80} />
          <p className="hint">
            {band === "teen" ? "First name and last initial is enough. " : ""}
            {signup
              ? "Sign up once, even if you’re coming more than one day."
              : "Check in once. You can pick every character you’d like to be considered for below."}
          </p>
        </div>
      ) : null}

      {signup && <DaysPicker days={info.days ?? []} picked={days} setPicked={setDays} who={child ? who : "you"} />}

      {/* ---------- contact ---------- */}
      {!child && (
        <fieldset className="optional-box">
          <legend style={{ float: "left", width: "100%", marginBottom: 4 }}>
            <strong style={{ color: "var(--ink)", fontSize: 16 }}>How to reach you</strong>
          </legend>
          <p className="hint">
            {band === "adult" ? "An email or phone number, for callbacks and the cast list." : "Optional for you. We’ll also ask for a parent or guardian below."}
          </p>
          <div className="row2 stack-sm">
            <div className="field">
              <label htmlFor="ci-email">Email</label>
              <input id="ci-email" name="email" type="email" inputMode="email" autoComplete="email" maxLength={200} defaultValue={initial?.email ?? ""} />
            </div>
            <div className="field">
              <label htmlFor="ci-phone">Phone</label>
              <input id="ci-phone" name="phone" type="tel" autoComplete="tel" maxLength={40} defaultValue={initial?.phone ?? ""} />
            </div>
          </div>
        </fieldset>
      )}
      {band !== "adult" && (
        <fieldset className="optional-box">
          <legend style={{ float: "left", width: "100%", marginBottom: 4 }}>
            <strong style={{ color: "var(--ink)", fontSize: 16 }}>{mode === "parent" ? "Your details" : "Parent or guardian"}</strong>
          </legend>
          <p className="hint">
            {mode === "parent"
              ? `The audition team contacts you, not ${who}, about callbacks and rehearsals.`
              : "Required for performers under 18. Their email or phone is enough."}
          </p>
          <div className="field">
            <label htmlFor="ci-gname">{mode === "parent" ? "Your name" : "Parent or guardian name"}</label>
            <input id="ci-gname" name="guardian_name" autoComplete={mode === "parent" ? "name" : "off"} maxLength={120} defaultValue={initial?.guardian_name ?? ""} />
          </div>
          <div className="row2 stack-sm">
            <div className="field">
              <label htmlFor="ci-gemail">{mode === "parent" ? "Your email" : "Their email"}</label>
              <input id="ci-gemail" name="guardian_email" type="email" inputMode="email" maxLength={200} defaultValue={initial?.guardian_email ?? ""} />
            </div>
            <div className="field">
              <label htmlFor="ci-gphone">{mode === "parent" ? "Your phone" : "Their phone"}</label>
              <input id="ci-gphone" name="guardian_phone" type="tel" maxLength={40} defaultValue={initial?.guardian_phone ?? ""} />
            </div>
          </div>
        </fieldset>
      )}

      {!signup && (
        <>
      {/* ---------- headshot ---------- */}
      <div className="field">
        <label htmlFor="ci-headshot">Headshot (optional)</label>
        {keptHeadshot && !headshot ? (
          <p className="hint">
            A photo is on file.{" "}
            <button type="button" className="linkbtn" style={{ display: "inline", padding: 0, minHeight: 0 }} onClick={() => setKeptHeadshot("")}>
              Remove it
            </button>
          </p>
        ) : null}
        <input id="ci-headshot" type="file" accept="image/*" onChange={(e) => setHeadshot(e.target.files?.[0] ?? null)} />
        <p className="hint">
          {child
            ? `A clear photo of ${who}’s face helps the team remember who’s who.`
            : "A clear photo of your face helps the team remember who’s who. Take one now or pick one from your photos."}
        </p>
      </div>

      {/* ---------- song and music ---------- */}
      <div className="row2 stack-sm">
        <div className="field">
          <label htmlFor="ci-song">Song title</label>
          <input id="ci-song" name="song" required maxLength={160} defaultValue={initial?.song ?? ""} />
        </div>
        <div className="field">
          <label htmlFor="ci-show">From the show</label>
          <input id="ci-show" name="show" maxLength={160} defaultValue={initial?.show ?? ""} />
        </div>
      </div>

      <fieldset>
        <legend>Music for the pianist</legend>
        <div className="seg">
          {(
            [
              ["sheet", "Sheet music"],
              ["track", "Upload a track"],
              ["link", "Track link"],
              ["phone", "Track on my phone"],
            ] as const
          ).map(([v, label]) => (
            <label key={v}>
              <input
                type="radio"
                name="music_type"
                value={v}
                checked={musicType === v}
                onChange={() => {
                  setMusicType(v);
                  setFiles([]);
                }}
              />
              {label}
            </label>
          ))}
        </div>
      </fieldset>

      {needsUpload && (
        <div className="field">
          <label htmlFor="ci-files">
            {musicType === "sheet" ? "Upload marked music (PDF or photos of each page)" : "Upload the backing track (MP3, M4A or WAV)"}
          </label>
          {keptOfType.length > 0 && files.length === 0 && (
            <div className="note">
              <strong>On file:</strong> {keptOfType.map((k) => k.name).join(", ")}.{" "}
              <button type="button" className="linkbtn" style={{ display: "inline", padding: 0, minHeight: 0 }} onClick={() => setKept([])}>
                Remove
              </button>
              <br />
              <span className="hint">Upload new files below to replace them.</span>
            </div>
          )}
          <input
            id="ci-files"
            key={musicType}
            type="file"
            multiple={musicType === "sheet"}
            accept={musicType === "sheet" ? SHEET_ACCEPT : TRACK_ACCEPT}
            onChange={(e) => setFiles(Array.from(e.target.files ?? []))}
          />
          <p className="hint">
            {musicType === "sheet" ? "Mark the cut on the pages before you upload. Up to 20 MB per file." : "Start the track at the cut. Up to 50 MB, which fits about 5 minutes of WAV."}
          </p>
        </div>
      )}
      {musicType === "link" && (
        <div className="field">
          <label htmlFor="ci-url">Link to the track (Drive, Dropbox, YouTube)</label>
          <input id="ci-url" name="track_link" type="url" inputMode="url" placeholder="https://" maxLength={500} defaultValue={initial?.track_link ?? ""} />
        </div>
      )}

      {musicType === "sheet" && (
        <div className="row2">
          <div className="field">
            <label htmlFor="ci-start">Cut starts at</label>
            <input id="ci-start" name="cut_start" placeholder="m. 42" maxLength={40} defaultValue={initial?.cut_start ?? ""} />
          </div>
          <div className="field">
            <label htmlFor="ci-end">Cut ends at</label>
            <input id="ci-end" name="cut_end" placeholder="m. 58" maxLength={40} defaultValue={initial?.cut_end ?? ""} />
          </div>
        </div>
      )}

      <details className="optional-box" open={Boolean(initial?.song_key || initial?.first_note || initial?.tempo)}>
        <summary>
          <span>
            <strong>Musical details</strong> <span className="hint">(optional)</span>
          </span>
          <span className="hint">Key, first note, tempo. Skip this if you’re not sure. The pianist will work it out.</span>
        </summary>
        <div className="row3" style={{ marginTop: 12 }}>
          <div className="field">
            <label htmlFor="ci-key">Key</label>
            <input id="ci-key" name="song_key" placeholder="E♭ major" maxLength={40} defaultValue={initial?.song_key ?? ""} />
          </div>
          <div className="field">
            <label htmlFor="ci-note">First note sung</label>
            <input id="ci-note" name="first_note" className="mono" placeholder="Bb3" maxLength={12} defaultValue={initial?.first_note ?? ""} />
          </div>
          <div className="field">
            <label htmlFor="ci-tempo">Tempo (beats per minute)</label>
            <input id="ci-tempo" name="tempo" className="mono" inputMode="numeric" placeholder="112" maxLength={3} defaultValue={initial?.tempo ?? ""} />
          </div>
        </div>
      </details>
      <div className="field">
        <label htmlFor="ci-msg">Note for the pianist (optional)</label>
        <textarea id="ci-msg" name="note" rows={2} maxLength={500} defaultValue={initial?.note ?? ""} />
      </div>
        </>
      )}

      {info.characters.length > 0 && (
        <fieldset>
          <legend>
            {signup
              ? `Parts ${child ? `${who} is` : "you’re"} interested in (if ${child ? "they know" : "you know"})`
              : `Characters ${child ? `${who} would` : "you’d"} like to be considered for`}
          </legend>
          <div className="chips">
            {info.characters.map((c) => (
              <label className="chip" key={c.id}>
                <input
                  type="checkbox"
                  checked={chars.includes(c.id)}
                  onChange={(e) => setChars((cur) => (e.target.checked ? [...cur, c.id] : cur.filter((x) => x !== c.id)))}
                />
                {c.name}
              </label>
            ))}
          </div>
        </fieldset>
      )}

      {questions.length > 0 && (
        <Questions questions={questions} answers={answers} setAnswers={setAnswers} />
      )}

      {signup && (
        <div className="field">
          <label htmlFor="ci-snote">Anything else the team should know (optional)</label>
          <textarea id="ci-snote" name="signup_note" rows={2} maxLength={500} defaultValue={initial?.note ?? ""}
            placeholder="Coming late on Saturday, auditioning with a sibling, dance experience" />
        </div>
      )}

      <Conflicts info={info} rows={conflicts} setRows={setConflicts} none={noConflicts} setNone={setNoConflicts}
        initialNotes={initial?.conflict_notes ?? ""} />

      {/* ---------- consent ---------- */}
      <fieldset className="optional-box">
        <legend style={{ float: "left", width: "100%", marginBottom: 4 }}>
          <strong style={{ color: "var(--ink)", fontSize: 16 }}>Your information</strong>
        </legend>
        <p className="hint">
          Only the audition team at {theatre} sees this {signup ? "sign-up" : "check-in"}.{" "}
          {mode === "new"
            ? `You can change or remove ${signup ? "your sign-up" : "it"} later from the link you get next.`
            : mode === "parent"
              ? "You can change or remove it any time from the link in your email."
              : "You can change or remove it any time from this page."}
        </p>
        <label className="follow" style={{ padding: 0, alignItems: "flex-start" }}>
          <input type="checkbox" name="consent_contact" defaultChecked={initial?.consent_contact ?? false} style={{ marginTop: 3 }} />
          <span>
            {mode === "parent"
              ? `${theatre} can contact me about ${who} for this production: callbacks, the cast list and rehearsal updates.`
              : band === "teen"
                ? `${theatre} can contact me and my parent or guardian about this production: callbacks, the cast list and rehearsal updates.`
                : `${theatre} can contact me about this production: callbacks, the cast list and rehearsal updates.`}
          </span>
        </label>
        <label className="follow" style={{ padding: 0, alignItems: "flex-start" }}>
          <input type="checkbox" name="consent_keep" defaultChecked={initial?.consent_keep ?? false} style={{ marginTop: 3 }} />
          <span>
            {child
              ? `Keep ${who}’s audition on file for a year so ${theatre} can consider them for future shows. Otherwise it’s deleted after 90 days.`
              : `Keep my audition on file so ${theatre} can consider me for future shows.`}
          </span>
        </label>
      </fieldset>

      <p className="err" role="alert">{error}</p>
      <button className="btn primary big wide" type="submit" disabled={!!busy}>
        {busy ?? submitLabel}
      </button>
    </form>
  );
}

/* ---------- custom questions ---------- */

function Questions({
  questions,
  answers,
  setAnswers,
}: {
  questions: Question[];
  answers: Record<string, string>;
  setAnswers: (fn: (cur: Record<string, string>) => Record<string, string>) => void;
}) {
  const set = (id: string, v: string) => setAnswers((cur) => ({ ...cur, [id]: v }));
  return (
    <div className="stack" style={{ gap: 14 }}>
      {questions.map((q) => {
        const label = `${q.label}${q.required ? "" : " (optional)"}`;
        if (q.type === "text") {
          return (
            <div className="field" key={q.id}>
              <label htmlFor={`q-${q.id}`}>{label}</label>
              <textarea id={`q-${q.id}`} rows={2} maxLength={500} value={answers[q.id] ?? ""} onChange={(e) => set(q.id, e.target.value)} />
            </div>
          );
        }
        const opts = q.type === "yesno" ? [["yes", "Yes"], ["no", "No"]] : q.options.map((o) => [o, o]);
        return (
          <fieldset key={q.id}>
            <legend>{label}</legend>
            <div className="seg">
              {opts.map(([v, l]) => (
                <label key={v}>
                  <input type="radio" name={`q-${q.id}`} value={v} checked={answers[q.id] === v} onChange={() => set(q.id, v)} />
                  {l}
                </label>
              ))}
            </div>
          </fieldset>
        );
      })}
    </div>
  );
}

/* ---------- conflicts ---------- */

type ConflictRow = { id: number; date: string; allDay: boolean; start: string; end: string; note: string };
let nextRowId = 1;
const blankConflict = (): ConflictRow => ({ id: nextRowId++, date: "", allDay: true, start: "", end: "", note: "" });
const toRow = (c: { date: string; start: string; end: string; note: string }): ConflictRow => ({
  id: nextRowId++, date: c.date, allDay: !c.start && !c.end, start: c.start, end: c.end, note: c.note,
});

function Conflicts({
  info,
  rows,
  setRows,
  none,
  setNone,
  initialNotes,
}: {
  info: FormInfo;
  rows: ConflictRow[];
  setRows: (r: ConflictRow[]) => void;
  none: boolean;
  setNone: (v: boolean) => void;
  initialNotes: string;
}) {
  const edit = (id: number, patch: Partial<ConflictRow>) => setRows(rows.map((r) => (r.id === id ? { ...r, ...patch } : r)));
  const events = info.events ?? [];
  const [month, setMonth] = useState(() => initialMonth(events));
  const marked = new Set(rows.map((r) => r.date).filter(Boolean));
  const scheduled = (date: string) =>
    events.filter((e) => e.date === date).map((e) => `${eventName(e)}, ${eventTime(e)}`).join(" · ");

  // Tapping a day marks it as a conflict, tapping again clears it.
  function toggleDay(date: string) {
    if (marked.has(date)) {
      setRows(rows.filter((r) => r.date !== date));
    } else {
      setRows([...rows, { ...blankConflict(), date }].sort((x, y) => (x.date || "~").localeCompare(y.date || "~")));
      setNone(false);
    }
  }

  return (
    <fieldset className="optional-box">
      <legend style={{ float: "left", width: "100%", marginBottom: 4 }}>
        <strong style={{ color: "var(--ink)", fontSize: 16 }}>Rehearsal conflicts</strong>
      </legend>
      {info.rehearsal_info ? (
        <div className="note" style={{ whiteSpace: "pre-wrap" }}>
          <strong>Rehearsal schedule:</strong> {info.rehearsal_info}
        </div>
      ) : null}
      {events.length > 0 ? (
        <>
          <p className="hint">
            Here’s the rehearsal calendar. <strong>Tap any day you can’t make.</strong> Tap it again to undo. Then add times or a reason
            below if it’s only part of the day.
          </p>
          <Calendar events={events} month={month} onMonth={setMonth} onDay={toggleDay} marked={marked} />
        </>
      ) : (
        <p className="hint">
          List any dates you already know you can’t make: work, school events, trips. The director uses this when building the schedule.
        </p>
      )}
      {rows.length > 0 && events.length > 0 && <strong style={{ marginTop: 4 }}>Days you can’t make ({rows.length})</strong>}
      {rows.map((r, i) => (
        <div key={r.id} className="conflict-row">
          {events.length > 0 && r.date ? (
            <div className="field" style={{ gridColumn: "1 / span 1" }}>
              <span className="label">Day {i + 1}</span>
              <strong>{formatDay(r.date)}</strong>
              {scheduled(r.date) && <span className="hint">{scheduled(r.date)}</span>}
            </div>
          ) : (
            <div className="field">
              <label htmlFor={`cf-d-${r.id}`}>Date {i + 1}</label>
              <input id={`cf-d-${r.id}`} type="date" value={r.date} onChange={(e) => edit(r.id, { date: e.target.value })} />
            </div>
          )}
          <label className="follow" style={{ padding: 0, alignSelf: "end" }}>
            <input type="checkbox" checked={r.allDay} onChange={(e) => edit(r.id, { allDay: e.target.checked })} /> All day
          </label>
          {!r.allDay && (
            <>
              <div className="field">
                <label htmlFor={`cf-s-${r.id}`}>From</label>
                <input id={`cf-s-${r.id}`} type="time" value={r.start} onChange={(e) => edit(r.id, { start: e.target.value })} />
              </div>
              <div className="field">
                <label htmlFor={`cf-e-${r.id}`}>Until</label>
                <input id={`cf-e-${r.id}`} type="time" value={r.end} onChange={(e) => edit(r.id, { end: e.target.value })} />
              </div>
            </>
          )}
          <div className="field cf-note">
            <label htmlFor={`cf-n-${r.id}`}>Reason (optional)</label>
            <input id={`cf-n-${r.id}`} value={r.note} maxLength={200} placeholder="Work, school concert, family trip"
              onChange={(e) => edit(r.id, { note: e.target.value })} />
          </div>
          <button type="button" className="linkbtn" onClick={() => setRows(rows.filter((x) => x.id !== r.id))}>
            {r.date ? `Remove ${formatDay(r.date)}` : "Remove this date"}
          </button>
        </div>
      ))}
      <div className="inline">
        <button type="button" className="btn" onClick={() => { setRows([...rows, blankConflict()]); setNone(false); }}>
          {events.length ? "Add a date not on the calendar" : rows.length ? "Add another date" : "Add a conflict"}
        </button>
        {rows.length === 0 && (
          <label className="follow" style={{ padding: 0 }}>
            <input type="checkbox" checked={none} onChange={(e) => setNone(e.target.checked)} /> No conflicts
          </label>
        )}
      </div>
      <div className="field">
        <label htmlFor="ci-conflict-notes">Anything else about the schedule (optional)</label>
        <textarea id="ci-conflict-notes" name="conflict_notes" rows={2} maxLength={1000} defaultValue={initialNotes}
          placeholder="Every other weekend with family, out of town Thanksgiving week" />
      </div>
    </fieldset>
  );
}

/* ---------- audition days (sign up ahead) ---------- */

function DaysPicker({
  days,
  picked,
  setPicked,
  who,
}: {
  days: AuditionDay[];
  picked: Record<string, string>;
  setPicked: (fn: (cur: Record<string, string>) => Record<string, string>) => void;
  who: string;
}) {
  if (days.length === 0) return <p className="hint">The team hasn’t added audition days yet. Check back soon.</p>;
  return (
    <fieldset>
      <legend>Which days {who === "you" ? "are you" : `is ${who}`} coming?</legend>
      <p className="hint" style={{ marginTop: -4 }}>Pick every day you plan to be there.</p>
      <div className="day-pick">
        {days.map((d) => {
          const on = d.id in picked;
          return (
            <div key={d.id} className={`day-card${on ? " on" : ""}`}>
              <label className="day-main">
                <input
                  type="checkbox"
                  checked={on}
                  onChange={(e) =>
                    setPicked((cur) => {
                      const next = { ...cur };
                      if (e.target.checked) next[d.id] = "";
                      else delete next[d.id];
                      return next;
                    })
                  }
                />
                <span>
                  <strong>{dayTitle(d)}</strong>
                  {dayDetails(d) && <span className="hint" style={{ display: "block" }}>{dayDetails(d)}</span>}
                </span>
              </label>
              {on && d.slots.length > 0 && (
                <div className="field" style={{ marginTop: 10 }}>
                  <label htmlFor={`slot-${d.id}`}>Time slot</label>
                  <select id={`slot-${d.id}`} value={picked[d.id]} onChange={(e) => setPicked((cur) => ({ ...cur, [d.id]: e.target.value }))}>
                    <option value="">Any time</option>
                    {d.slots.map((sl) => (
                      <option key={sl.id} value={sl.id}>{timeSpan(sl.start_time, sl.end_time)}</option>
                    ))}
                  </select>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </fieldset>
  );
}
