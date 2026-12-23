export interface FileSearch {
  terms: string[];
  without: string[];
  title: string[];
  types: string[];
  owners: string[];
  starred: boolean;
  before: string | null;
  after: string | null;
}

export declare function plain(text: string): string;
export declare function readSearch(
  text: string,
  write?: (text: string) => string,
): FileSearch;
export declare function isEmptySearch(search: FileSearch): boolean;
export declare function fitsSearch(
  search: FileSearch,
  file: {
    kind: string;
    ext: string;
    ownerId: string;
    updatedAt: string;
    starred: boolean;
  },
  who: {
    me: string;
    people: readonly { id: string; name: string; handle: string }[];
  },
): boolean;
export declare function searchName(file: {
  title: string;
  ext: string;
}): string;
export declare function hasWords(
  search: FileSearch,
  name: string,
  body?: string,
): boolean;
export declare function nameScore(search: FileSearch, name: string): number;
