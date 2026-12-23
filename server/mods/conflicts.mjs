/* Several mods can add to the same spot, and all of them show. Only taking a spot
   over is for one: the newest mod wins, and people are told about the others. */

/** The spots a mod takes over: anchors, and screens one of its pages replaces. */
export const takes = (manifest) => [
  ...manifest.inject
    .filter((i) => i.position === "replace")
    .map((i) => i.anchor),
  ...manifest.pages.filter((p) => p.replaces).map((p) => p.replaces),
];

/**
 * Other mods that take over the same spots, as `[{ spot, mod }]`.
 * `others` is `[{ name, manifest }]`.
 */
export function clashes(manifest, others) {
  const mine = new Set(takes(manifest));
  return others.flatMap(({ name, manifest: other }) =>
    takes(other)
      .filter((spot) => mine.has(spot))
      .map((spot) => ({ spot, mod: name })),
  );
}
