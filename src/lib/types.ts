export type Theatre = { id: string; name: string; team_code: string; created_by: string };
export type Member = { theatre_id: string; user_id: string; role: "owner" | "staff" };
export type Production = {
  id: string;
  theatre_id: string;
  title: string;
  rehearsal_info: string;
  questions: Question[];
  signup_code: string;
  signup_open: boolean;
  signup_note: string;
  created_at: string;
};

/** A question the team adds to the check-in form. */
export type QuestionType = "text" | "yesno" | "choice";
export type Question = { id: string; label: string; type: QuestionType; options: string[]; required: boolean };

export type Character = {
  id: string;
  production_id: string;
  name: string;
  voice: string;
  low_note: string;
  high_note: string;
  notes: string;
  sort: number;
};

export type Session = {
  id: string;
  production_id: string;
  name: string;
  checkin_code: string;
  checkin_open: boolean;
  current_auditioner_id: string | null;
  /** Audition day details, shown on the sign-up page. */
  date: string | null;
  start_time: string;
  end_time: string;
  location: string;
  created_at: string;
};

/** An optional time slot within an audition day. */
export type AuditionSlot = { id: string; session_id: string; start_time: string; end_time: string };

/** Someone who signed up ahead of auditions. */
export type Signup = {
  id: string;
  production_id: string;
  name: string;
  age_band: AgeBand;
  email: string;
  phone: string;
  guardian_name: string;
  guardian_email: string;
  guardian_phone: string;
  consent_keep: boolean;
  consent_contact: boolean;
  parent_status: "none" | "waiting" | "confirmed";
  character_ids: string[];
  answers: Record<string, string>;
  conflicts: Conflict[];
  conflict_notes: string;
  no_conflicts: boolean;
  note: string;
  created_at: string;
};
export type SignupDay = { signup_id: string; session_id: string; slot_id: string | null; auditioner_id: string | null; reminded_at: string | null };

export type MusicFile = { path: string; name: string; type: string };
export type MusicType = "sheet" | "track" | "link" | "phone";
/** 18 or older, 13 to 17, or under 13 (a parent finishes check-in). */
export type AgeBand = "adult" | "teen" | "child";

export type Auditioner = {
  id: string;
  session_id: string;
  slot: number;
  name: string;
  song: string;
  show: string;
  music_type: MusicType | "pending";
  files: MusicFile[];
  track_link: string;
  cut_start: string;
  cut_end: string;
  song_key: string;
  first_note: string;
  tempo: number | null;
  note: string;
  character_ids: string[];
  status: "waiting" | "singing" | "done";
  headshot_path: string;
  conflicts: Conflict[];
  conflict_notes: string;
  no_conflicts: boolean;
  age_band: AgeBand;
  email: string;
  phone: string;
  guardian_name: string;
  guardian_email: string;
  guardian_phone: string;
  consent_keep: boolean;
  consent_contact: boolean;
  parent_status: "none" | "waiting" | "confirmed";
  answers: Record<string, string>;
  created_at: string;
};

/** An under-13 whose parent hasn't finished check-in yet. Not in the queue. */
export const waitingForParent = (a: Pick<Auditioner, "parent_status">) => a.parent_status === "waiting";

export type EventKind = "rehearsal" | "tech" | "performance" | "other";

/** A date on the rehearsal calendar. Times are "HH:MM" or blank. */
export type RehearsalEvent = {
  id: string;
  production_id?: string;
  date: string;
  start_time: string;
  end_time: string;
  kind: EventKind;
  title: string;
  notes: string;
};

/** A hard rehearsal conflict. start and end are "HH:MM", or blank for all day. */
export type Conflict = { date: string; start: string; end: string; note: string };

export type Score = {
  auditioner_id: string;
  voice: string;
  low_note: string;
  high_note: string;
  belt_note: string;
  rating: number | null;
  notes: string;
  callback_ids: string[];
  acting_rating: number | null;
  acting_notes: string;
  updated_at: string;
};

export type Casting = {
  character_id: string;
  auditioner_id: string;
  status: "considering" | "callback" | "cast";
  note: string;
  created_at: string;
};

export type CheckinInfo = {
  session_id: string;
  session?: string;
  code?: string;
  open: boolean;
  production: string;
  theatre: string;
  rehearsal_info: string;
  characters: { id: string; name: string }[];
  events?: RehearsalEvent[];
  questions?: Question[];
};

/** An audition day as performers see it on the sign-up page. */
export type AuditionDay = {
  id: string;
  name: string;
  date: string | null;
  start_time: string;
  end_time: string;
  location: string;
  checkin_open: boolean;
  slots: { id: string; start_time: string; end_time: string }[];
};

export type SignupInfo = Omit<CheckinInfo, "session_id" | "session" | "open"> & {
  production_id: string;
  code: string;
  open: boolean;
  note: string;
  days: AuditionDay[];
};

/** What a performer's sign-up link shows. */
export type MySignup = {
  can_edit: boolean;
  name: string;
  age_band: AgeBand;
  parent_status: Signup["parent_status"];
  info: SignupInfo;
  days: { session_id: string; slot_id: string | null; checked_in_slot: number | null; checkin_code: string | null }[];
  entry: Signup | null;
};

/** What a performer's private link shows. */
export type MyCheckin = {
  can_edit: boolean;
  slot: number;
  name: string;
  age_band: AgeBand;
  status: "waiting" | "singing" | "done";
  parent_status: Auditioner["parent_status"];
  now_slot: number | null;
  ahead: number;
  info: CheckinInfo;
  entry: Auditioner | null;
};

export const MUSIC_LABEL: Record<MusicType | "pending", string> = {
  pending: "waiting for parent",
  sheet: "sheet music",
  track: "backing track",
  link: "track link",
  phone: "track on phone",
};

export function missingMusic(a: Pick<Auditioner, "music_type" | "files" | "track_link">): boolean {
  if (a.music_type === "pending") return false;
  if (a.music_type === "sheet" || a.music_type === "track") return a.files.length === 0;
  if (a.music_type === "link") return !a.track_link;
  return false;
}

/** Upload limits shared by the check-in form and the upload API. */
export const MAX_FILE_BYTES = 20 * 1024 * 1024; // sheet music
export const MAX_AUDIO_BYTES = 50 * 1024 * 1024; // WAV runs about 10 MB a minute
export const MAX_FILES = 8;
export const SHEET_TYPES = ["application/pdf", "image/jpeg", "image/png", "image/webp", "image/heic"];
export const AUDIO_TYPES = ["audio/mpeg", "audio/mp4", "audio/x-m4a", "audio/aac", "audio/wav", "audio/x-wav"];

export const maxBytesFor = (type: string) => (type.startsWith("audio/") ? MAX_AUDIO_BYTES : MAX_FILE_BYTES);

const BY_EXTENSION: Record<string, string> = {
  pdf: "application/pdf", jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", webp: "image/webp",
  heic: "image/heic", mp3: "audio/mpeg", m4a: "audio/mp4", aac: "audio/aac", wav: "audio/wav",
};
const ALIASES: Record<string, string> = {
  "audio/wave": "audio/wav", "audio/vnd.wave": "audio/wav", "audio/x-pn-wav": "audio/wav",
  "audio/mp3": "audio/mpeg", "audio/x-mp3": "audio/mpeg", "audio/x-mpeg": "audio/mpeg",
};

/**
 * One standard type per file. Browsers label WAV and MP3 several ways, and
 * some send no type at all, so fall back to the file extension.
 */
export function normalizeType(name: string, type: string): string {
  const t = (type || "").toLowerCase().split(";")[0].trim();
  if (t && ALIASES[t]) return ALIASES[t];
  if (t && t !== "application/octet-stream") return t;
  const ext = name.toLowerCase().split(".").pop() ?? "";
  return BY_EXTENSION[ext] ?? t;
}
