import { useEffect } from "react";
import { create } from "zustand";
import { runChatRuntimeStartup } from "@/app/lib/chatRuntimeStartup";
import { wordsOf } from "../failure";
import { syncHqHarnessAuth } from "./syncHqHarnessAuth";

interface Engine {
  state: "starting" | "ready" | "failed";
  why: string;
}

const useEngineState = create<Engine>(() => ({ state: "starting", why: "" }));

/** Safe to call again: while it starts, and once it runs, that does nothing. */
export async function startEngine(): Promise<void> {
  if (useEngineState.getState().state === "failed")
    useEngineState.setState({ state: "starting", why: "" });
  try {
    await runChatRuntimeStartup();
    await syncHqHarnessAuth();
    useEngineState.setState({ state: "ready" });
  } catch (error) {
    useEngineState.setState({ state: "failed", why: wordsOf(error) });
  }
}

/** What runs the agents on this computer. It takes some seconds and memory, so it starts
    when somebody opens the desk and not together with HQ, which most people use without
    ever coding. It then runs until HQ is closed. */
export function useEngine(): Engine {
  useEffect(() => {
    void startEngine();
  }, []);
  return useEngineState();
}
