import { type RefObject, useRef, useState } from "react";
import { FaIcon } from "../../../components/FaIcon";
import { Badge, Btn } from "../../../ui";
import { marketingApi } from "../../api";
import { Pill, QUIET, STRONG } from "../../parts";
import type { AdCreative, MarketingHub } from "../../types";
import { publicUrl } from "../../useMarketing";

/** What the server takes. */
const TYPES =
  "video/mp4,video/quicktime,video/webm,image/png,image/jpeg,image/webp,image/gif";

/** The takes of an ad: watching one, adding more, and removing them. */
export function Footage({
  hub,
  creative,
  video,
}: {
  hub: MarketingHub;
  creative: AdCreative;
  /** The one that plays, for comments on a moment of it. */
  video: RefObject<HTMLVideoElement | null>;
}) {
  const picker = useRef<HTMLInputElement>(null);
  const [chosen, setChosen] = useState<string | null>(null);
  const [sending, setSending] = useState<{ name: string; part: number }>();
  const { assets, hooks, title, ratios } = creative;
  const shown =
    assets.find((a) => a.url === chosen) ?? creative.media ?? assets[0];

  // One after the other, so that the bar means something and a slow line is not shared.
  const upload = async (files: File[]) => {
    for (const file of files) {
      setSending({ name: file.name, part: 0 });
      const asset = await marketingApi.uploadMedia(
        hub.id,
        creative.id,
        file,
        file.type.startsWith("image/") ? "static" : "cut",
        { onProgress: (part) => setSending({ name: file.name, part }) },
      );
      if (asset) setChosen(asset.url);
    }
    setSending(undefined);
  };

  return (
    <>
      <input
        ref={picker}
        type="file"
        multiple
        accept={TYPES}
        aria-label="Footage"
        className="hidden"
        onChange={(e) => {
          const files = [...(e.target.files ?? [])];
          e.target.value = "";
          void upload(files);
        }}
      />
      {shown ? (
        <div style={{ background: "var(--b-fixed-black)" }}>
          {shown.kind === "video" ? (
            <video
              key={shown.url}
              ref={video}
              src={publicUrl(shown.url)}
              controls
              playsInline
              className="w-full max-h-72 object-contain"
            >
              <track kind="captions" />
            </video>
          ) : (
            <img
              src={publicUrl(shown.url)}
              alt={title}
              className="w-full max-h-72 object-contain"
            />
          )}
        </div>
      ) : (
        <div
          className="p-6 flex flex-col items-center justify-center text-center min-h-40 gap-2.5"
          style={{ background: "var(--b-cement-100)" }}
        >
          <span className="flex gap-1.5">
            {ratios.map((r) => (
              <Badge key={r}>{r}</Badge>
            ))}
          </span>
          <p className="text-sm font-medium max-w-md" style={STRONG}>
            {hooks[0]?.overlay || hooks[0]?.line || title}
          </p>
          <p className="text-xs" style={QUIET}>
            No footage yet. Upload it, or share the brief with somebody who
            films it.
          </p>
        </div>
      )}

      <div className="px-4 py-2 flex flex-wrap items-center gap-1.5">
        <Btn
          size="xs"
          icon="upload"
          disabled={Boolean(sending)}
          onClick={() => picker.current?.click()}
        >
          Upload footage
        </Btn>
        {sending && (
          <span
            role="status"
            className="text-[11px] tabular-nums truncate"
            style={QUIET}
          >
            {sending.name}: {Math.round(sending.part * 100)}%
          </span>
        )}
        {assets.length > 1 &&
          assets.map((a) => (
            <Pill
              key={a.url}
              on={a === shown}
              accent="#2b6bff"
              onClick={() => setChosen(a.url)}
            >
              <span className="truncate max-w-40">{a.filename}</span>
            </Pill>
          ))}
        {shown?.id && (
          <button
            type="button"
            aria-label={`Remove ${shown.filename}`}
            title={`Remove ${shown.filename}`}
            onClick={() =>
              shown.id &&
              void marketingApi.removeMedia(hub.id, creative.id, shown.id)
            }
            className="b-icon-btn b-hover-btn ml-auto"
            style={QUIET}
          >
            <FaIcon name="trash" className="w-3.5 h-3.5" />
          </button>
        )}
      </div>
    </>
  );
}
