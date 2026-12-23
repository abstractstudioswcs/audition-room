import "server-only";

// Sends email through Resend (resend.com). Needs RESEND_API_KEY and EMAIL_FROM,
// for example: EMAIL_FROM="Audition Room <auditions@yourtheatre.org>" on a
// domain verified in Resend. Without them the app still works: parents get a
// QR code on the child's screen instead of an email.

export const emailConfigured = () => Boolean(process.env.RESEND_API_KEY && process.env.EMAIL_FROM);

export type Mail = { to: string; subject: string; text: string; html: string };

export async function sendEmail(mail: Mail): Promise<boolean> {
  if (!emailConfigured()) return false;
  try {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        authorization: `Bearer ${process.env.RESEND_API_KEY}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({ from: process.env.EMAIL_FROM, to: [mail.to], subject: mail.subject, text: mail.text, html: mail.html }),
    });
    return res.ok;
  } catch {
    return false;
  }
}

const esc = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

/** Plain, readable email: paragraphs and one button. */
function layout(paragraphs: string[], button: { label: string; href: string }, after: string[] = []): { text: string; html: string } {
  const p = (t: string) => `<p style="margin:0 0 14px;font:16px/1.5 -apple-system,Segoe UI,Roboto,sans-serif;color:#2A1B4A">${esc(t)}</p>`;
  const html = [
    `<div style="max-width:560px;margin:0 auto;padding:24px">`,
    ...paragraphs.map(p),
    `<p style="margin:22px 0"><a href="${esc(button.href)}" style="display:inline-block;background:#C8301F;color:#fff;text-decoration:none;font:700 16px -apple-system,Segoe UI,Roboto,sans-serif;padding:14px 24px;border-radius:14px;border-bottom:4px solid #8F1F14">${esc(button.label)}</a></p>`,
    p(`Or open this link: ${button.href}`),
    ...after.map(p),
    `</div>`,
  ].join("");
  const text = [...paragraphs, `${button.label}: ${button.href}`, ...after].join("\n\n");
  return { text, html };
}

export function parentInviteEmail(o: { to: string; child: string; production: string; theatre: string; link: string }): Mail {
  return {
    to: o.to,
    subject: `Finish ${o.child}’s audition check-in for ${o.production}`,
    ...layout(
      [
        `${o.child} is checking in to audition for ${o.production} with ${o.theatre}.`,
        `Because ${o.child} is under 13, we need a parent or guardian to finish the check-in. It takes about two minutes: song, music for the pianist, and your contact details.`,
        `So far we only have ${o.child}’s first name and this email address. ${o.child} won’t be called to sing until you finish.`,
      ],
      { label: `Finish ${o.child}’s check-in`, href: o.link },
      [
        "If you didn’t expect this, open the link and tap “Remove this check-in”, or just ignore this email. Unfinished check-ins are deleted after 7 days.",
      ],
    ),
  };
}

export function parentConfirmEmail(o: { to: string; child: string; slot: number; production: string; link: string; keepDays: number }): Mail {
  return {
    to: o.to,
    subject: `${o.child} is checked in: number ${o.slot}`,
    ...layout(
      [
        `Thanks. ${o.child} is checked in to audition for ${o.production} as number ${o.slot}.`,
        `Use the link below any time to see their place in line, change their song or details, or delete their check-in.`,
        `The audition team keeps this information for ${o.keepDays === 365 ? "a year, because you asked us to keep it on file" : "90 days"}, then it’s deleted. It isn’t shared outside the audition team.`,
      ],
      { label: "Review or change the check-in", href: o.link },
      ["Keep this email. Anyone with the link can change or delete the check-in."],
    ),
  };
}

export function performerLinkEmail(o: { to: string; name: string; slot: number; production: string; link: string }): Mail {
  return {
    to: o.to,
    subject: `You’re number ${o.slot} for ${o.production}`,
    ...layout(
      [
        `You’re checked in, ${o.name}. Your audition number is ${o.slot}.`,
        "Open the link below to see your place in line, change your song or conflicts, or remove your check-in.",
      ],
      { label: "See my check-in", href: o.link },
      ["Keep this email to yourself. Anyone with the link can change your check-in."],
    ),
  };
}

/* ---------- sign up ahead ---------- */

export function signupLinkEmail(o: { to: string; name: string; production: string; days: string[]; link: string }): Mail {
  return {
    to: o.to,
    subject: `You’re signed up to audition for ${o.production}`,
    ...layout(
      [
        `Thanks, ${o.name}. You’re signed up to audition for ${o.production}.`,
        `You said you’re coming: ${o.days.join("; ")}.`,
        "On the day, open the link below and tap “Check in now”. Your details are already filled in, so you’ll just add your song and music.",
      ],
      { label: "See my sign-up", href: o.link },
      ["Use the same link to change your days or remove your sign-up. Keep it to yourself."],
    ),
  };
}

export function signupReminderEmail(o: { to: string; name: string; child: boolean; production: string; theatre: string; days: string[]; link: string }): Mail {
  const who = o.child ? o.name : "you";
  return {
    to: o.to,
    subject: `Auditions tomorrow: ${o.production}`,
    ...layout(
      [
        `A reminder that ${o.child ? `${o.name} is` : "you’re"} signed up to audition for ${o.production} with ${o.theatre} tomorrow.`,
        ...o.days,
        `When ${o.child ? "you get there" : "you arrive"}, open the link below and tap “Check in now” to get ${o.child ? `${o.name}’s` : "your"} audition number. Have ${o.child ? "their" : "your"} music ready to upload or bring.`,
      ],
      { label: o.child ? `Check ${o.name} in` : "Check in", href: o.link },
      [`Can’t make it? Use the same link to change days or remove ${o.child ? `${who}’s sign-up` : "your sign-up"}.`],
    ),
  };
}

export function parentSignupInviteEmail(o: { to: string; child: string; production: string; theatre: string; link: string }): Mail {
  return {
    to: o.to,
    subject: `Finish ${o.child}’s audition sign-up for ${o.production}`,
    ...layout(
      [
        `${o.child} wants to sign up to audition for ${o.production} with ${o.theatre}.`,
        `Because ${o.child} is under 13, we need a parent or guardian to finish signing up: which audition days you’re coming and how to reach you.`,
        `So far we only have ${o.child}’s first name and this email address.`,
      ],
      { label: `Finish ${o.child}’s sign-up`, href: o.link },
      ["If you didn’t expect this, open the link and tap “Remove this sign-up”, or ignore this email. Unfinished sign-ups are deleted after 7 days."],
    ),
  };
}

export function parentSignupConfirmEmail(o: { to: string; child: string; production: string; link: string; keepDays: number }): Mail {
  return {
    to: o.to,
    subject: `${o.child} is signed up for ${o.production} auditions`,
    ...layout(
      [
        `Thanks. ${o.child} is signed up to audition for ${o.production}.`,
        "On audition day, open the link below and tap “Check in now”. You’ll add their song and music, and they’ll get their number right away.",
        `The audition team keeps this information for ${o.keepDays === 365 ? "a year, because you asked us to keep it on file" : "90 days"}, then it’s deleted.`,
      ],
      { label: "Review the sign-up", href: o.link },
      ["Keep this email. Anyone with the link can change or delete the sign-up."],
    ),
  };
}
