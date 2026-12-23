"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useState } from "react";
import { ProductionFrame, productionTabs } from "@/components/production-frame";
import { AGE_LABEL, ContactInfo } from "@/components/scoring-desk";
import { conflictSummary } from "@/lib/conflicts";
import { dayDetails, dayTitle, timeSpan } from "@/lib/days";
import { supabaseBrowser } from "@/lib/supabase/client";
import type { Session, Signup } from "@/lib/types";
import { useProduction, type ProductionData } from "@/lib/use-production";

export function SignupsBoard() {
  const productionId = useParams<{ id: string }>().id;
  const { data, state, live, refresh } = useProduction(productionId);
  return (
    <ProductionFrame data={data} state={state} live={live} tabs={productionTabs()}>
      {(d) => <Board d={d} refresh={refresh} />}
    </ProductionFrame>
  );
}

const byDate = (a: Session, b: Session) => (a.date ?? "9999").localeCompare(b.date ?? "9999") || a.created_at.localeCompare(b.created_at);

function Board({ d, refresh }: { d: ProductionData; refresh: () => void }) {
  const [day, setDay] = useState<string>("all");
  const [armed, setArmed] = useState<string | null>(null);
  const days = [...d.sessions].sort(byDate);
  const p = d.production;

  if (!p.signup_code) {
    return (
      <div className="empty">
        <h2>Sign up ahead isn’t turned on yet</h2>
        <p className="lede">Run the sign-up update in Supabase, then open sign-up from Setup.</p>
      </div>
    );
  }

  const daysFor = (su: Signup) => d.signupDays.filter((x) => x.signup_id === su.id);
  const list = d.signups
    .filter((su) => day === "all" || daysFor(su).some((x) => x.session_id === day))
    .sort((a, b) => a.name.localeCompare(b.name));
  const interest = d.characters
    .map((c) => ({ c, n: list.filter((su) => su.character_ids.includes(c.id)).length }))
    .sort((a, b) => b.n - a.n);

  async function remove(su: Signup) {
    if (armed !== su.id) {
      setArmed(su.id);
      setTimeout(() => setArmed((cur) => (cur === su.id ? null : cur)), 5000);
      return;
    }
    setArmed(null);
    await supabaseBrowser().from("signups").delete().eq("id", su.id);
    refresh();
  }

  return (
    <div className="stack">
      <div className="spread">
        <div>
          <h1 style={{ fontSize: 34 }}>Sign-ups</h1>
          <p className="lede">
            {d.signups.length === 0 ? "No one has signed up yet." : `${d.signups.length} ${d.signups.length === 1 ? "person has" : "people have"} signed up.`}{" "}
            {p.signup_open ? "Sign-up is open." : "Sign-up is closed."}
          </p>
        </div>
        <Link className="btn" href={`/app/p/${p.id}`}>Sign-up link and settings</Link>
      </div>

      {days.length > 0 && (
        <div className="day-grid">
          {days.map((s) => {
            const rows = d.signupDays.filter((x) => x.session_id === s.id);
            const checked = rows.filter((x) => x.auditioner_id).length;
            const slots = d.slots.filter((x) => x.session_id === s.id);
            return (
              <button key={s.id} type="button" className="day-count" aria-pressed={day === s.id} style={{ textAlign: "left", cursor: "pointer", color: "inherit", font: "inherit" }}
                onClick={() => setDay(day === s.id ? "all" : s.id)}>
                <strong style={{ fontSize: 17 }}>{dayTitle(s)}</strong>
                {dayDetails(s) && <span className="hint">{dayDetails(s)}</span>}
                <span className="big">{rows.length}</span>
                <span className="hint">signed up{checked ? ` · ${checked} checked in` : ""}</span>
                {slots.length > 0 && (
                  <span className="hint">
                    {slots.map((sl) => `${timeSpan(sl.start_time, "")}: ${rows.filter((x) => x.slot_id === sl.id).length}`).join(" · ")}
                    {rows.some((x) => !x.slot_id) ? ` · any time: ${rows.filter((x) => !x.slot_id).length}` : ""}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      )}

      {interest.some((x) => x.n > 0) && (
        <section className="panel">
          <h2 style={{ fontSize: 20 }}>Interest by part{day !== "all" ? `, ${dayTitle(days.find((s) => s.id === day)!)}` : ""}</h2>
          <div className="chips">
            {interest.map(({ c, n }) => (
              <span key={c.id} className="chip" style={{ cursor: "default" }}>{c.name} · {n}</span>
            ))}
          </div>
        </section>
      )}

      <section className="panel" style={{ padding: 0, overflow: "hidden" }}>
        <div className="spread" style={{ padding: "18px 22px 0" }}>
          <h2 style={{ fontSize: 20 }}>{day === "all" ? "Everyone" : `Coming ${dayTitle(days.find((s) => s.id === day)!)}`}</h2>
          {day !== "all" && <button className="btn small" type="button" onClick={() => setDay("all")}>Show all days</button>}
        </div>
        {list.length === 0 ? (
          <p className="hint" style={{ padding: "8px 22px 22px" }}>No sign-ups {day === "all" ? "yet" : "for this day yet"}.</p>
        ) : (
          <div style={{ overflowX: "auto" }}>
            <table style={{ width: "100%", borderCollapse: "collapse", minWidth: 900 }}>
              <thead>
                <tr>
                  {["Name", "Days", "Interested in", "Conflicts", "Contact", ""].map((h) => (
                    <th key={h} style={{ textAlign: "left", fontSize: 13, color: "var(--muted)", fontWeight: 600, padding: "12px 14px" }}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {list.map((su) => {
                  const mine = daysFor(su);
                  return (
                    <tr key={su.id} style={{ borderTop: "1px solid var(--line)", verticalAlign: "top" }}>
                      <td style={{ padding: "12px 14px" }}>
                        <strong>{su.name}</strong>
                        <span className="hint" style={{ display: "block" }}>
                          {su.age_band !== "adult" ? AGE_LABEL[su.age_band] : ""}
                          {su.parent_status === "waiting" ? `${su.age_band !== "adult" ? " · " : ""}Waiting for parent` : ""}
                        </span>
                        {su.note && <span className="hint" style={{ display: "block", whiteSpace: "pre-wrap" }}>{su.note}</span>}
                      </td>
                      <td style={{ padding: "12px 14px", fontSize: 14 }}>
                        {mine.map((x) => {
                          const s = d.sessions.find((y) => y.id === x.session_id);
                          const sl = d.slots.find((y) => y.id === x.slot_id);
                          const a = d.auditioners.find((y) => y.id === x.auditioner_id);
                          return (
                            <span key={x.session_id} style={{ display: "block" }}>
                              {s ? dayTitle(s) : "Removed day"}
                              {sl ? `, ${timeSpan(sl.start_time, sl.end_time)}` : ""}
                              {a ? <span className="saved"> · checked in, #{a.slot}</span> : null}
                            </span>
                          );
                        })}
                      </td>
                      <td style={{ padding: "12px 14px", fontSize: 14 }}>
                        {d.characters.filter((c) => su.character_ids.includes(c.id)).map((c) => c.name).join(", ") || <span className="hint">Not sure yet</span>}
                      </td>
                      <td style={{ padding: "12px 14px", fontSize: 14, maxWidth: 220 }}>{conflictSummary(su)}</td>
                      <td style={{ padding: "12px 14px", fontSize: 14, maxWidth: 240 }}><ContactInfo a={su} /></td>
                      <td style={{ padding: "12px 14px" }}>
                        <button className="linkbtn" type="button" onClick={() => remove(su)}>
                          {armed === su.id ? `Tap again to remove ${su.name}` : "Remove"}
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
