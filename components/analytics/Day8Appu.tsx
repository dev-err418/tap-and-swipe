import type { Day8Proceeds } from "@/lib/version-cohort-conversions";

const dollars = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });
const users = new Intl.NumberFormat("en-US");

export default function Day8Appu({ metric }: { metric?: Day8Proceeds }) {
  const value = metric?.users && metric.proceeds != null ? dollars.format(metric.proceeds / metric.users) : "—";
  return <>{value}{metric && <span className="ml-1 text-muted-foreground" title="Users with eight full days of follow-up">
    ({users.format(metric.users)})
  </span>}</>;
}
