import { type RefObject, useState } from "react";
import { usePersonName } from "../../../products/parts";
import { Btn, Checkbox, Input } from "../../../ui";
import { marketingApi } from "../../api";
import { clock } from "../../format";
import { QUIET, STRONG, SUNKEN } from "../../parts";
import type { AdCreative, MarketingHub } from "../../types";

/** What people say about the footage, each at the moment of the film where they stopped. */
export function Comments({
  hub,
  creative,
  video,
}: {
  hub: MarketingHub;
  creative: AdCreative;
  video: RefObject<HTMLVideoElement | null>;
}) {
  const [text, setText] = useState("");
  const nameOf = usePersonName();
  const isFilm = (creative.media ?? creative.assets[0])?.kind === "video";
  return (
    <div className="px-4 py-3 space-y-2" style={SUNKEN}>
      <form
        className="flex items-center gap-1.5"
        onSubmit={(e) => e.preventDefault()}
      >
        <div className="flex-1 min-w-0">
          <Input
            aria-label="Comment"
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder={
              isFilm ? "Say something about this moment" : "Say something"
            }
          />
        </div>
        <Btn
          type="submit"
          disabled={!text.trim()}
          action={async () => {
            const said = await marketingApi.addComment(hub.id, creative.id, {
              sec: video.current?.currentTime ?? 0,
              text: text.trim(),
            });
            if (said) setText("");
          }}
        >
          Comment
        </Btn>
      </form>
      {creative.comments.length > 0 && (
        <ul className="space-y-1">
          {creative.comments.map((c) => (
            <li
              key={c.id}
              className="flex items-start gap-2 text-xs px-2.5 py-1.5 rounded-(--b-radius-control)"
              style={{ background: "var(--b-white)" }}
            >
              <Checkbox
                aria-label={`Done: ${c.text}`}
                checked={c.resolved}
                onChange={(resolved) =>
                  void marketingApi.resolveComment(
                    hub.id,
                    creative.id,
                    c.id,
                    resolved,
                  )
                }
              />
              {isFilm && (
                <button
                  type="button"
                  onClick={() => {
                    if (video.current) video.current.currentTime = c.sec;
                  }}
                  aria-label={`Go to ${clock(c.sec)}`}
                  className="font-medium tabular-nums shrink-0 hover:underline"
                  style={{ color: "var(--b-blueprint-400)" }}
                >
                  {clock(c.sec)}
                </button>
              )}
              <span
                className={c.resolved ? "flex-1 line-through" : "flex-1"}
                style={c.resolved ? QUIET : STRONG}
              >
                {c.text}
              </span>
              <span className="shrink-0" style={QUIET}>
                {nameOf(c.author)}
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
