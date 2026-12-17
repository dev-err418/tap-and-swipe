export function bestValues<T>(rows: T[], read: (row:T) => number | null, lower = false) {
  const values = rows.map(read).filter((v): v is number => v != null && Number.isFinite(v));
  const best = lower ? Math.min(...values) : Math.max(...values);
  return (row:T) => values.length > 1 && read(row) === best ? "pp-best" : undefined;
}
