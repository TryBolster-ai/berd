export declare function lacksManager(
  product: { stage: string },
  change: { kind: string; prNumber?: number | null },
): boolean;
export declare const CODED_BY_PEOPLE: readonly string[];
export declare function waitsForTests(change: {
  status: string;
  sha: string | null;
  checks: readonly { id: string; state: string }[];
}): boolean;
export declare const LONGEST: {
  readonly title: number;
  readonly what: number;
  readonly tryIt: number;
};
