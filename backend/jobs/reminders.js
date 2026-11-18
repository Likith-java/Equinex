import cron from "node-cron";
import Note from "../models/Note.js";
import Notification from "../models/Notification.js";

const IST = "+05:30";
const MIN = 60 * 1000;

// Today's date in India, as YYYY-MM-DD
const istDate = (offsetDays = 0) =>
  new Date(Date.now() + 5.5 * 60 * MIN + offsetDays * 24 * 60 * MIN).toISOString().slice(0, 10);

const at = (date, time) => new Date(`${date}T${time}:00${IST}`);

const prettyTime = (time) => {
  const [h, m] = time.split(":").map(Number);
  const hour = h % 12 || 12;
  return `${hour}:${String(m).padStart(2, "0")} ${h >= 12 ? "PM" : "AM"}`;
};

export async function runReminders() {
  const now = Date.now();

  // Only notes with a time, around today (India date)
  const notes = await Note.find({
    time: { $ne: "" },
    date: { $in: [istDate(-1), istDate(0), istDate(1)] },
  });

  for (const note of notes) {
    const due = at(note.date, note.time).getTime();
    if (Number.isNaN(due) || now >= due) continue; // the time has passed

    const when = prettyTime(note.time);
    const triggers = [
      {
        kind: "morning",
        at: at(note.date, "08:00").getTime(),
        title: `Today: ${note.title}`,
        message: `Your reminder is at ${when} today.`,
      },
      {
        kind: "30min",
        at: due - 30 * MIN,
        title: `In 30 minutes: ${note.title}`,
        message: `Your reminder is at ${when}.`,
      },
      {
        kind: "5min",
        at: due - 5 * MIN,
        title: `In 5 minutes: ${note.title}`,
        message: `Your reminder is at ${when}.`,
      },
    ];

    for (const t of triggers) {
      // Not time yet, or it was already in the past when the note was saved/edited
      if (t.at > now || t.at < note.updatedAt.getTime()) continue;

      const key = `${note._id}|${t.kind}|${note.date}|${note.time}`;
      try {
        await Notification.create({
          user: note.user,
          note: note._id,
          title: t.title,
          message: note.details ? `${t.message} ${note.details}` : t.message,
          key,
        });
        console.log(`Reminder created: ${key}`);
      } catch (err) {
        if (err.code !== 11000) console.error("Reminder error:", err.message); // 11000 = already created
      }
    }
  }
}

export function startReminders() {
  cron.schedule("* * * * *", () => {
    runReminders().catch((err) => console.error("Reminder job failed:", err.message));
  });
  console.log("Reminder scheduler started (IST)");
}