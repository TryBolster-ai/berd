import { ProductError } from "./errors.mjs";

/**
 * Refuses unless an admin let HQ change this repo. Asked each time something would write
 * to it: when a change is begun, taken on, sent, built and merged. The settings can change
 * while one is on its way, and merging used to go through all the same.
 *
 * `repo` is one of a product's repos, or undefined when it is not tied to it any more.
 */
export function mustBeChangeable(repo) {
  if (repo?.access !== "change")
    throw new ProductError(
      `${repo?.repo ?? "That repo"} may not be changed. Change that in the settings`,
      409,
    );
}
