/* When no AI account was connected, the app used to post one of these in the name of the
   agent, whatever was asked: that it had analysed tests, inspected repos or checked
   permissions. None of it happened. They are still in conversations, and an agent that
   reads one takes it for something it did. */
const MADE_UP = [
  /^On it via .+\. Inspecting linked repos and preparing a clean branch for "/s,
  /^Updated the live component spec in .+ using Bolster tokens\./s,
  /^Analyzed active conversion tests and queued updated creative recommendations for "/,
  /^Checked scoped IAM, secret redaction, and repo permissions via /,
  /^Got it — running via .+ and syncing updates back to channel memory\./s,
];

export const isMadeUp = (text) => MADE_UP.some((said) => said.test(text));
