import { cn } from "@/shared/lib/cn";
import { openExternalUrl } from "../../../platform/bridge";
import {
  openAddress,
  shortAddress,
  toAddress,
} from "../../editors/page/features/inline/links/addresses";

/** What a click on it opens. Null for text that is not an address after all. */
const addressOf = (type: string, text: string) => {
  if (type === "email") return `mailto:${text}`;
  if (type === "phone") return `tel:${text.replace(/[^+\d]/g, "")}`;
  return toAddress(text);
};

/** A web address, an email address or a phone number that can be clicked. The rest of
    the cell is left to be selected and changed. */
export function Address({
  type,
  text,
  wrap,
}: {
  type: "link" | "email" | "phone";
  text: string;
  wrap: boolean;
}) {
  const href = addressOf(type, text);
  if (!href) return <span className="b-db-words">{text}</span>;
  return (
    <a
      href={href}
      tabIndex={-1}
      className={cn("b-db-address", wrap && "is-wrapped")}
      onPointerDown={(e) => e.stopPropagation()}
      onClick={(e) => {
        e.preventDefault();
        e.stopPropagation();
        if (type === "link") openAddress(href);
        else void openExternalUrl(href);
      }}
    >
      {type === "link" ? shortAddress(text) : text}
    </a>
  );
}
