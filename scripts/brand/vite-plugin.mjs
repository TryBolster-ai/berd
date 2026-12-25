import { bringBrandAssets, brandSource } from "./assets.mjs";

/** Gives every start and build of Bolster HQ its licensed font and icons, without a
    step to remember. When they can't be had although the checkout they come from is
    there, a build stops, or the app it makes would be handed out with solid icons.
    Starting HQ to work on it only warns. */
export function bolsterBrand() {
  return {
    name: "bolster-brand",
    configResolved({ command, logger }) {
      try {
        if (bringBrandAssets())
          logger.info("Brought in Bolster's licensed font and icons");
      } catch (error) {
        const why = `Bolster's licensed font and icons could not be taken from ${brandSource()}: ${error.message}`;
        if (command === "build") throw new Error(why, { cause: error });
        logger.warn(`${why}. HQ shows its free ones.`);
      }
    },
  };
}
