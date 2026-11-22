import { describe, expect, it } from "vitest";
import { sessionQueue } from "./queue";
import type { Auditioner } from "./types";

type Item = Pick<Auditioner, "id" | "session_id" | "slot" | "status" | "parent_status">;
const a = (id: string, slot: number, status: Item["status"] = "waiting", parent_status: Item["parent_status"] = "none", session_id = "s"): Item =>
  ({ id, slot, status, parent_status, session_id });

const list = [a("c", 3), a("a", 1, "done"), a("b", 2, "singing"), a("kid", 4, "waiting", "waiting"), a("d", 5), a("x", 1, "waiting", "none", "other")];
const ids = (xs: Item[]) => xs.map((x) => x.id);

describe("sessionQueue", () => {
  it("orders by number and skips whoever is singing", () => {
    const q = sessionQueue(list, { id: "s", current_auditioner_id: "b" });
    expect(q.current?.id).toBe("b");
    expect(ids(q.waiting)).toEqual(["c", "d"]);
    expect(q.next?.id).toBe("c");
    expect(q.onDeck?.id).toBe("d");
    expect(ids(q.finished)).toEqual(["a"]);
  });

  it("keeps under-13s out of line until a parent finishes", () => {
    const q = sessionQueue(list, { id: "s", current_auditioner_id: null });
    expect(ids(q.parentPending)).toEqual(["kid"]);
    expect(ids(q.waiting)).toEqual(["b", "c", "d"]);
  });
});
