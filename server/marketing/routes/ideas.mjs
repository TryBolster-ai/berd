import { newCreative } from "../creatives.mjs";
import { MarketingError } from "../errors.mjs";
import { newId } from "../ids.mjs";
import { AD_PLATFORMS } from "../store.mjs";
import { newSwipe, swipeFromUrl } from "../swipes.mjs";

const hook = (fields) => ({ id: newId("h"), ...fields });

/** Ads of others and what buyers say, and briefs made from both. */
export const ideaRoutes = () => {
  const addSwipe = async (edit, swipe) => {
    await edit((hub) => ({ swipes: [swipe, ...hub.swipes] }));
    return { swipe };
  };
  const addBrief = async (edit, make, alsoChange = () => ({})) => {
    let creative;
    await edit((hub) => {
      creative = newCreative(hub, make(hub));
      return {
        creatives: [creative, ...hub.creatives],
        ...alsoChange(hub),
      };
    });
    return { creative };
  };
  const found = (list, id, what) => {
    const one = list.find((it) => it.id === id);
    if (!one) throw new MarketingError(`${what} not found`, 404);
    return one;
  };

  return {
    "POST swipes": async ({ body, edit }) => {
      const sent = await body();
      return addSwipe(
        edit,
        newSwipe({
          ...sent,
          platform: AD_PLATFORMS.includes(sent.platform)
            ? sent.platform
            : "meta",
        }),
      );
    },
    "POST swipes/from-url": async ({ body, edit }) =>
      addSwipe(edit, await swipeFromUrl((await body()).url)),
    "DELETE swipes/:id": ({ params, edit }) =>
      edit((hub) => ({
        swipes: hub.swipes.filter((s) => s.id !== params.id),
      })).then(() => undefined),
    "POST swipes/:id/brief": ({ hub, params, edit }) => {
      const s = found(hub.swipes, params.id, "Saved ad");
      return addBrief(edit, () => ({
        title: `Answer to ${s.brand}`,
        format: s.format,
        angle: s.angle,
        platforms: [s.platform],
        iterationNote: `From an ad of ${s.brand}`,
        hooks: s.hookText
          ? [
              hook({
                label: "Their hook",
                line: s.hookText,
                visual: "",
                overlay: "",
              }),
            ]
          : [],
      }));
    },

    "POST objections": async ({ body, edit }) => {
      const { quote, source, bucket, frequency } = await body();
      const words = String(quote ?? "")
        .trim()
        .slice(0, 1000);
      if (!words) throw new MarketingError("Write what they said");
      const objection = {
        id: newId("obj"),
        quote: words,
        source: String(source || "Customer").slice(0, 120),
        bucket: String(bucket || "Other").slice(0, 60),
        frequency: Math.max(1, Math.round(Number(frequency) || 1)),
        briefCount: 0,
      };
      await edit((hub) => ({ objections: [objection, ...hub.objections] }));
      return { objection };
    },
    "DELETE objections/:id": ({ params, edit }) =>
      edit((hub) => ({
        objections: hub.objections.filter((o) => o.id !== params.id),
      })).then(() => undefined),
    "POST objections/:id/brief": ({ hub, params, edit }) => {
      const o = found(hub.objections, params.id, "Quote");
      return addBrief(
        edit,
        () => ({
          title: `Answer to "${o.quote.slice(0, 50)}"`,
          angle: o.quote,
          iterationNote: `From ${o.source}`,
          hooks: [
            hook({
              label: "Their words",
              line: `"${o.quote}"`,
              visual: "Somebody reads it out to the camera",
              overlay: o.bucket,
            }),
          ],
        }),
        (now) => ({
          objections: now.objections.map((it) =>
            it.id === o.id ? { ...it, briefCount: it.briefCount + 1 } : it,
          ),
        }),
      );
    },
  };
};
