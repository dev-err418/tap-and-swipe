import { CalendarDays, Instagram } from "lucide-react";
import { Card } from "@/components/ui/card";
import { short } from "@/lib/product-pulse";
import { localTime, type Studio } from "@/lib/versy-content/model";
import { scheduleWeek } from "@/lib/versy-content/schedule";

const weekday = new Intl.DateTimeFormat("en-GB", { weekday: "short", timeZone: "UTC" });
export function StudioSchedule({ studio, now, scope }: { studio?: Studio; now: number; scope: string }) {
  const rows = studio ? scheduleWeek(studio, now, scope) : [];
  const total = rows.reduce((n, row) => n + row.total, 0);
  return (
    <Card className="pp-frame cs-schedule gap-0 py-0" aria-label="Seven-day schedule">
      <div className="pp-controls">
        <CalendarDays size={15} aria-hidden />
        <h2>Next 7 days</h2>
        <span className="pp-meta">
          {studio
            ? total + " scheduled · Publishing " + (studio.enabled ? "on" : "off")
            : "Loading schedule…"}
        </span>
      </div>
      {studio && !rows.length && <p>No account for this language.</p>}
      {rows.map(({ account, days, total }) => (
        <section key={account.id} className="cs-week">
          <div>
            <h3>
              <Instagram size={15} aria-hidden />@{account.handle}
            </h3>
            <span>
              {account.zone} · {total} {total === 1 ? "video" : "videos"}
            </span>
          </div>
          <div className="cs-days">
            {days.map(({ date, reels }, i) => (
              <div key={date} className={i === 0 ? "cs-today" : undefined}>
                <time dateTime={date} title={short(date)}>
                  {i === 0 ? "Today" : weekday.format(Date.parse(date))} <span>{date.slice(8)}</span>
                </time>
                <strong className={reels.length ? "cs-booked" : undefined}>{reels.length}</strong>
              </div>
            ))}
          </div>
          {!!total && (
            <details>
              <summary>View scheduled videos</summary>
              {days.flatMap(({ date, reels }) =>
                reels.map((r) => (
                  <p key={r.id}>
                    <time>
                      {short(date)} · {localTime(r.at!, account.zone).slice(11)}
                    </time>{" "}
                    {r.title} · {r.mode} · {r.state}
                  </p>
                )),
              )}
            </details>
          )}
        </section>
      ))}
    </Card>
  );
}
