import { waitingForParent, type Auditioner, type Session } from "./types";

type QueueItem = Pick<Auditioner, "id" | "session_id" | "slot" | "status" | "parent_status">;

/**
 * Who's singing, who's next and who's still to come in one session, in the
 * order the accompanist calls them. Under-13s stay out of the line until a
 * parent finishes their check-in.
 */
export function sessionQueue<A extends QueueItem>(all: A[], session: Pick<Session, "id" | "current_auditioner_id">) {
  const mine = all.filter((a) => a.session_id === session.id).sort((x, y) => x.slot - y.slot);
  const currentRaw = mine.find((a) => a.id === session.current_auditioner_id);
  const current = currentRaw && currentRaw.status !== "done" ? currentRaw : null;
  const waiting = mine.filter((a) => a.status !== "done" && a.id !== current?.id && !waitingForParent(a));
  const finished = mine.filter((a) => a.status === "done");
  const parentPending = mine.filter((a) => a.status !== "done" && a.id !== current?.id && waitingForParent(a));
  return { mine, current, waiting, next: waiting[0] as A | undefined, onDeck: waiting[1] as A | undefined, finished, parentPending };
}
