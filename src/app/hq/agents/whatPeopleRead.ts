import type { AgentState } from "./agentState";

/** All that others in HQ are told of the work on somebody's computer. What the agent runs,
    what it says and which folders there are stays with that person. */
export const PEOPLE_READ: Record<AgentState, string> = {
  working: "Working on it",
  waiting: "Waiting for an answer",
  idle: "Stopped for now",
};
