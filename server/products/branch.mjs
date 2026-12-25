const slug = (title) =>
  title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40);

/**
 * The branch a change is written on. One change has one branch for good, whoever goes on
 * with it: HQ's agent, a person, or the same person on another computer. So everybody
 * finds what is there, and HQ knows whose a pull request is without guessing.
 *
 * Whoever can read the repo can read its name, and the title is in it. Not for the fix of a
 * reported bug before it has a plan: until then its title is what somebody reported, and a
 * customer may be named there. Colleagues write such reports too, so who it came from makes
 * no difference.
 */
export const branchOf = (
  { handle },
  { id, title, branch, bugId = null, plan = null },
) => {
  if (branch) return branch;
  const words = bugId && !plan ? "fix" : slug(title);
  return `hq/${handle}/${[words, id.slice(-6)].filter(Boolean).join("-")}`;
};
