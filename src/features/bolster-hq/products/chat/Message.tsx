import type { ReactNode } from "react";
import { MessageText } from "../../chat/MessageText";
import { FaIcon } from "../../components/FaIcon";
import { useBolsterHqStore } from "../../store/useBolsterHqStore";
import { clock, Muted, Picture, Pill, usePersonName } from "../parts";
import type { PmMessage, ProductDetail } from "../types";
import { MockupButton } from "../work/changeParts";
import { PlanCard } from "../work/PlanCard";

/** One message, with the plan, mock-up or picture that came with it. */
export function Message({
  message,
  detail,
  past,
}: {
  message: PmMessage;
  detail: ProductDetail;
  /** The same change comes up again further down. */
  past: boolean;
}) {
  const nameOf = usePersonName();
  const change = detail.changes.find((c) => c.id === message.changeId);
  const { authorId, mockupId, pictureIds } = message;
  const plannedAgain = change?.plan?.writtenAt;
  return (
    <Row
      face={authorId ? <Initials personId={authorId} /> : <Sparkles />}
      name={authorId ? nameOf(authorId) : `@${detail.product.handle}`}
      isManager={!authorId}
      time={clock(message.createdAt)}
    >
      {message.failed ? (
        <p
          className="text-sm whitespace-pre-wrap break-words"
          style={{ color: "var(--b-danger-ink)" }}
        >
          {message.text}
        </p>
      ) : (
        <MessageText text={message.text} />
      )}
      {pictureIds.map((id) => (
        <Picture
          key={id}
          id={id}
          alt="A picture sent with this message"
          className="mt-2 max-h-72 max-w-full rounded-(--b-radius)"
        />
      ))}
      {/* Its plan has a button for the same mock-up. */}
      {mockupId && change?.mockupId !== mockupId && (
        <MockupButton
          detail={detail}
          mockupId={mockupId}
          className="mt-1 block text-xs font-medium hover:underline text-(--b-blueprint)"
        />
      )}
      {change && (
        <div className="mt-2">
          <PlanCard
            change={change}
            detail={detail}
            past={past}
            replaced={Boolean(plannedAgain && message.createdAt < plannedAgain)}
          />
        </div>
      )}
    </Row>
  );
}

/** What it is doing now, in the place its next message will take. */
export function BusyLine({ handle, busy }: { handle: string; busy: string }) {
  return (
    <Row face={<Sparkles />} name={`@${handle}`} isManager>
      <Muted className="block py-0.5">{busy}…</Muted>
    </Row>
  );
}

function Row({
  face,
  name,
  isManager,
  time,
  children,
}: {
  face: ReactNode;
  name: string;
  isManager: boolean;
  time?: string;
  children: ReactNode;
}) {
  return (
    <div className="flex items-start gap-3">
      {face}
      <div className="flex-1 min-w-0">
        <div className="flex flex-wrap items-center gap-1.5 min-h-5">
          <span
            className="text-xs font-medium"
            style={{ color: "var(--b-pitch)" }}
          >
            {name}
          </span>
          {isManager && <Pill>Product manager</Pill>}
          {time && <Muted>{time}</Muted>}
        </div>
        <div className="max-w-3xl">{children}</div>
      </div>
    </div>
  );
}

const FACE =
  "w-8 h-8 rounded-(--b-radius) flex items-center justify-center text-xs font-medium shrink-0";

function Sparkles() {
  return (
    <span
      className={FACE}
      style={{
        background: "var(--b-ai-bg)",
        color: "var(--b-ai-fg)",
        border: "1px solid var(--b-ai-border)",
      }}
    >
      <FaIcon name="sparkles" className="w-3.5 h-3.5" />
    </span>
  );
}

function Initials({ personId }: { personId: string }) {
  const initials = useBolsterHqStore(
    (s) => s.people.find((p) => p.id === personId)?.initials,
  );
  return (
    <span
      aria-hidden
      className={FACE}
      style={{ background: "var(--b-cement-200)", color: "var(--b-pitch)" }}
    >
      {initials ?? <FaIcon name="user" className="w-3.5 h-3.5" />}
    </span>
  );
}
