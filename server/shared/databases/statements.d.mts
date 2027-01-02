export interface Statement {
  /** Where it begins and ends in the script. */
  from: number;
  to: number;
  /** The line it begins on, from 1. */
  line: number;
  text: string;
}

export declare function splitStatements(
  engine: string,
  script: string,
): Statement[];
