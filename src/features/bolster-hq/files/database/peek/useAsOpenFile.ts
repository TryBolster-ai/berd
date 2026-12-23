import { useEffect } from "react";
import { joinFile } from "../../screen/presence";
import { openFileActions, useOpenFile } from "../../screen/useOpenFile";
import { fileActions } from "../../useFiles";

/**
 * As long as a row is open in a peek, it is the open file: comments, the agent and
 * who else is there are about its page. Afterwards everything is about the page or
 * database behind it again.
 */
export function useAsOpenFile(fileId: string) {
  useEffect(() => {
    const { fileId: behind, editor, visitors } = useOpenFile.getState();
    openFileActions.reset(fileId);
    void fileActions.opened(fileId).catch(() => {});
    const leave = joinFile(fileId);
    return () => {
      leave();
      // Not when they already went somewhere else.
      if (useOpenFile.getState().fileId !== fileId) return;
      openFileActions.reset(behind);
      useOpenFile.setState({ editor, visitors });
    };
  }, [fileId]);
}
