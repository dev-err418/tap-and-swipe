import type { LabRun } from "./versy-lab";
import { parseLabRows } from "./versy-lab-report";
import { confidenceFor, meetsThreshold, meanContrast } from "./versy-lab-readiness";

type Cell = {
  left: string; right: string; users: number; earlyUsers: number; paidToDate: number; refunded: number; direct: number; trials: number;
  d1: number; retained: number; mature: number; paid: number; net: number | null; variance: number | null;
};
export type Overlap = {
  left: string; right: string; users: number; cells: Cell[]; confidenceLevel: number; signal: boolean;
  contrasts: { left: string; right: string; difference: number; adjustedP: number }[];
};
type Bucket = Cell & { squares: number };

// Merge disjoint paths. Reconstruct the second moment to retain between-path variation.
export function overlaps(raw: Record<string, unknown>[], runs: LabRun[]): Overlap[] {
  if (raw.length > 10000) throw Error("Truncated paths");
  const journey = runs.find(r => r.report === "journey")!;
  const active = [journey, ...runs.filter(r => r !== journey && r.launched && !r.analyzed)];
  const paths = raw.map(row => {
    const [arm] = parseLabRows([row], journey.platform);
    if (arm.experiment !== journey.id || !Array.isArray(row.path)) throw Error("Unknown path");
    const assignments = new Map([[journey.id, arm.variant]]);
    for (const item of row.path) {
      const [id, variant] = String(item).split("=");
      const test = active.find(t => t.id === id);
      if (!test) continue;
      if (!Object.hasOwn(test.variants, variant) || assignments.has(id)) throw Error("Conflicting path");
      assignments.set(id,variant);
    }
    const d1 = Number(row.d1), retained = Number(row.retained);
    if (![d1,retained].every(Number.isSafeInteger) || retained < 0 || retained > d1 || d1 > arm.users) throw Error("Invalid retention");
    return { assignments, arm, d1, retained };
  });
  const pairs: Overlap[] = [];
  let comparisons = 0;
  for (const [i,a] of active.entries()) for (const b of active.slice(i+1)) {
    const buckets = new Map<string, Bucket>();
    for (const {assignments, arm, d1, retained} of paths) {
      const left = assignments.get(a.id), right = assignments.get(b.id);
      if (!left || !right) continue;
      const key = left+"/"+right;
      const cell: Bucket = buckets.get(key) ?? {left,right,users:0,earlyUsers:0,paidToDate:0,refunded:0,direct:0,trials:0,d1:0,retained:0,mature:0,paid:0,net:0,variance:null,squares:0};
      cell.users += arm.users;
      cell.earlyUsers += arm.early!.users;
      cell.paidToDate += arm.refunds!.paid;
      cell.refunded += arm.refunds!.refunded;
      cell.direct += arm.early!.direct;
      cell.trials += arm.early!.trials;
      cell.d1 += d1;
      cell.retained += retained;
      cell.mature += arm.eligible;
      cell.paid += arm.successes;
      if (arm.eligible) {
        if (arm.proceeds == null || cell.net == null || (arm.eligible > 1 && arm.variance == null)) cell.net = null;
        else {
          cell.net += arm.proceeds;
          cell.squares += (arm.eligible-1) * (arm.variance ?? 0) + arm.proceeds ** 2 / arm.eligible;
        }
      }
      buckets.set(key,cell);
    }
    if (!buckets.size) continue;
    comparisons += (Object.keys(a.variants).length-1)*(Object.keys(b.variants).length-1);
    const cells = [...buckets.values()].map(({squares,...cell}) => {
      if (cell.mature > 1 && cell.net != null) cell.variance = Math.max(0,(squares-cell.net**2/cell.mature)/(cell.mature-1));
      return cell;
    });
    const pair: Overlap = {left:a.id,right:b.id,confidenceLevel:confidenceFor(a,b),signal:false,users:cells.reduce((n,c)=>n+c.users,0),cells,contrasts:[]};
    const baseA = a.plan!.control, baseB = b.plan!.control;
    for (const {left,right} of cells) {
      if (left === baseA || right === baseB) continue;
      const four = [[left,right],[left,baseB],[baseA,right],[baseA,baseB]]
        .map(([l,r]) => cells.find(c => c.left === l && c.right === r))
        .filter((c): c is Cell => !!c && c.mature >= 50 && c.paid >= 10 && c.net != null && (c.variance ?? 0) > 0);
      if (four.length !== 4) continue;
      const [ab,a0,b0,base] = four.map(c => c.net! / c.mature);
      const difference = ab - a0 - b0 + base;
      const p = meanContrast(four.map(c => ({n:c.mature, variance:c.variance!})),difference);
      pair.contrasts.push({left,right,difference,adjustedP:p});
    }
    pairs.push(pair);
  }
  for (const pair of pairs) {
    for (const test of pair.contrasts) test.adjustedP = Math.min(1, test.adjustedP * comparisons);
    pair.signal = pair.contrasts.some(c => meetsThreshold(c.adjustedP, pair.confidenceLevel));
  }
  return pairs.sort((a,b) => Number(b.signal)-Number(a.signal) || b.users-a.users);
}
