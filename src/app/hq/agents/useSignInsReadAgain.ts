import { useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
import { rerunDoctorReport } from "@/shared/api/useDoctorReport";

/** Reads again who is signed in to which agent here, and once more each time the person
    comes back to HQ, because they may have signed in with a terminal.

    Berd reads it when its settings open. HQ never shows those, so what was true when the
    desk was first opened stood there for good: an agent somebody was signed out of kept its
    green tick, and there was no button to sign in. */
export function useSignInsReadAgain(wanted = true) {
  const queries = useQueryClient();
  useEffect(() => {
    if (!wanted) return;
    const read = () => void rerunDoctorReport(queries);
    read();
    window.addEventListener("focus", read);
    return () => window.removeEventListener("focus", read);
  }, [wanted, queries]);
}
