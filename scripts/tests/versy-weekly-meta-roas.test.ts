import assert from "node:assert/strict";
import test from "node:test";
import { getVersyAnalyticsChecks } from "../../lib/versy-analytics-checks";
import { VERSY_META_FRANCE_V2_CAMPAIGN, VERSY_META_TRACKED_AD_SETS, roasDays } from "../../lib/versy-meta-roas";
import type { CampaignTransaction } from "../../lib/versy-meta-roas-queries";
import { buildVersyWeeklyMetaRoas, matureVersyWeeks, versyDay8Attribution } from "../../lib/versy-weekly-meta-roas";

const campaign = VERSY_META_FRANCE_V2_CAMPAIGN;
const adSet = VERSY_META_TRACKED_AD_SETS.find(set => set.parentId === campaign.id)!;
const installTs = Date.parse("2026-12-10T09:00:00Z");
const d8 = Date.parse("2026-12-18T09:00:00Z");
const firstMatureWeek = "2026-12-21T23:00:00.000Z";
const asOf = Date.parse(firstMatureWeek);
const days = roasDays(new Date(asOf));

function transaction(id: string, changes: Partial<CampaignTransaction> = {}): CampaignTransaction {
  const at = Date.parse("2026-12-17T17:00:00Z");
  return {
    id, transactionId: id, originalTransactionId: "subscription", name: "renewal", periodType: "NORMAL",
    campaignId: campaign.id, adSetId: adSet.id, isRefund: 0, proceeds: 24, installDay: campaign.launchDay,
    installTs, occurredAt: at, eventTs: at, attributionTs: at, insertedAt: at, ...changes,
  };
}

test("a Paris week appears only once its Sunday installs have eight full days", () => {
  assert.deepEqual(matureVersyWeeks(days, asOf - 1).map(week => week.from), ["2026-11-23", "2026-11-30"]);
  assert.deepEqual(matureVersyWeeks(days, asOf).map(week => week.from), ["2026-11-30", "2026-12-07"]);
});

test("D8 sums attributable net proceeds once and leaves unknown ad-set proceeds incomplete", () => {
  const rows = [
    transaction("trial", { name: "initial_purchase", proceeds: null, periodType: "TRIAL" }),
    transaction("charge"),
    transaction("duplicate", { transactionId: "charge", attributionTs: d8 - 1 }),
    transaction("refund", { transactionId: "charge", proceeds: 4, occurredAt: d8 - 1, isRefund: 1 }),
    transaction("late", { proceeds: 50, occurredAt: d8 }),
    transaction("other", { proceeds: 10, adSetId: "another-ad-set" }),
  ];
  const input = {
    asOf, days, campaigns: [{ id: campaign.id, label: campaign.name, country: "FR", platform: "ios" }],
    meta: { totals: [{ cid: campaign.id, day: campaign.launchDay, spend: 10 }], metaThrough: "2026-12-22" },
    adSetSpend: { rows: [{ id: adSet.id, day: campaign.launchDay, spend: 8 }], metaThrough: "2026-12-22" },
    rates: Object.fromEntries(days.map(day => [day.date, 1.25])),
  };
  const report = buildVersyWeeklyMetaRoas({ ...input, ledgers: [{ day8: versyDay8Attribution(rows, days, asOf) }] });
  const parent = report.rows.find(row => row.id === campaign.id)!;
  const child = report.rows.find(row => row.id === adSet.id)!;
  assert.equal(parent.firstFullWeekMaturesAt, firstMatureWeek);
  assert.equal(child.parentId, campaign.id);
  assert.deepEqual(parent.weeks[1], { spendEur: 10, proceedsEur: 24, roas: 2.4 });
  assert.deepEqual(child.weeks[1], { spendEur: 8, proceedsEur: 16, roas: 2 });
  assert.equal(child.daily[campaign.launchDay].roas, 2);
  rows.push(transaction("unassigned", { adSetId: "", proceeds: 10 }));
  const incomplete = buildVersyWeeklyMetaRoas({ ...input, ledgers: [{ day8: versyDay8Attribution(rows, days, asOf) }] });
  assert.equal(incomplete.rows.find(row => row.id === campaign.id)?.weeks[1].proceedsEur, 32);
  assert.deepEqual(incomplete.rows.find(row => row.id === adSet.id)?.weeks[1], { spendEur: 8, proceedsEur: null, roas: null });
});

test("Dot's daily review has a stable Lisbon ID and respects daylight saving", () => {
  const daily = (asOf: string) => getVersyAnalyticsChecks(Date.parse(asOf)).checks.find(check => check.id.startsWith("meta-roas-daily"));
  assert.equal(daily("2026-12-11T12:15:00Z")?.checkAt, "2026-12-12T09:00:00.000Z");
  assert.equal(daily("2026-12-12T11:00:00Z")?.id, "meta-roas-daily-2026-12-12");
  assert.equal(daily("2027-06-11T23:30:00Z")?.id, "meta-roas-daily-2027-06-12");
  assert.equal(daily("2027-06-11T23:30:00Z")?.checkAt, "2027-06-12T08:00:00.000Z");
});
