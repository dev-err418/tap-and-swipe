declare module "jstat" {
  export const jStat: {
    normal: { inv(p: number, mean: number, sd: number): number; cdf(x: number, mean: number, sd: number): number };
    studentt: { cdf(x: number, df: number): number };
    chisquare: { cdf(x: number, df: number): number };
  };
}
