import { CircleHelp } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogTrigger, DialogContent, DialogTitle } from "@/components/ui/dialog";

export function MetricGuide() {
  return (
    <Dialog>
      <DialogTrigger asChild>
        <Button
          variant="outline"
          size="icon-sm"
          className="shadow-none"
          aria-label="How Metrics Work"
          title="How Metrics Work"
        >
          <CircleHelp />
        </Button>
      </DialogTrigger>
      <DialogContent
        className="pp-frame max-h-[85dvh] overflow-y-auto text-sm text-card-foreground"
        aria-describedby={undefined}
      >
        <DialogTitle>Reading the numbers</DialogTitle>
        <div className="ads-guide">
          <h3>Blended performance</h3>
          <p>ROAS divides net proceeds by ad spend. APPU is net proceeds per user, including non-payers.</p>
          <p>
            DAU averages daily active devices across the week. Each device with a session counts once per app per
            Paris day, including returning users. Paid D7 retention measures how many users who paid by the end of
            day 7 started a session 168 to under 192 hours after install. Both upfront payments and converted
            trials count.
          </p>
          <p>
            The summary compares the latest seven install dates with complete day 7 results against the seven dates
            before them. The date picker changes the tables. The platform filter applies everywhere.
          </p>
          <h3>Country totals</h3>
          <p>
            Meta spend uses delivery country. Superwall counts each app and device once by install country and
            Paris date. The blend includes organic and unattributed installs and excludes known Apple Ads. Ad
            markets include countries with spend on either platform in the selected period.
          </p>
          <h3>Initial conversions</h3>
          <p>
            CPI is cost per install. CPC is cost per initial conversion. A trial start or an upfront subscription
            counts once per install. Country cost changes require spend every day in both periods.
          </p>
          <h3>Net proceeds</h3>
          <p>
            Net includes actual charges, renewals and refunds through day 7 at the install day’s ECB rate. Day 0
            starts at install. Day 7 ends 192 hours later, allowing seven-day trials to bill.
          </p>
          <h3>Trials converted</h3>
          <p>
            A trial counts as converted once a positive charge marked as a trial conversion is recorded on the same
            subscription. Trial net is the first payment less matching refunds. Total net includes trial net and
            upfront purchases. Recent cohorts show charges received so far.
          </p>
          <p>
            Campaign rows use recorded Superwall attribution. A blended return can include sales that would have
            happened without ads.
          </p>
        </div>
      </DialogContent>
    </Dialog>
  );
}
