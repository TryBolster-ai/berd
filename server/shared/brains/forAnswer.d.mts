interface Place {
  id: string;
  private: boolean;
  memberIds: readonly string[];
}

export declare function brainIdsForAnswer(
  workspace: {
    channels: readonly Place[];
    agents: readonly Place[];
    connectedRepos: readonly (Place & { isBrain: boolean })[];
  },
  userId: string,
  threadKey: string | null | undefined,
): string[];
