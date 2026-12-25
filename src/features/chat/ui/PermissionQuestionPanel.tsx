import type {
  PermissionOptionKind,
  RequestPermissionRequest,
} from "@agentclientprotocol/sdk";
import {
  type MouseEvent,
  type ReactNode,
  useId,
  useMemo,
  useState,
} from "react";
import { useTranslation } from "react-i18next";
import { useIsCut } from "@/features/chat/hooks/useIsCut";
import { useQuestionFocus } from "@/features/chat/hooks/useQuestionFocus";
import {
  alwaysAllowNote,
  denyEndsTurn,
} from "@/features/chat/lib/permissionAnswerNotes";
import {
  getPermissionQuestionDetails,
  type PermissionQuestionDetails,
} from "@/features/chat/lib/permissionQuestionDetails";
import { writeOutHidden } from "@/features/chat/lib/writeOutHidden";
import { useChatSessionStore } from "@/features/chat/stores/chatSessionStore";
import { usePermissionQuestionStore } from "@/features/chat/stores/permissionQuestionStore";
import { getCatalogEntry } from "@/features/providers/providerCatalog";
import { ToolDetailsViewport } from "@/shared/ui/ai-elements/tool";
import { Button } from "@/shared/ui/button";
import { FileDiffView } from "./FileDiffView";

/**
 * A question that has just come can not be allowed for this long. The next one
 * takes the place of the last, buttons included, and the second half of a
 * double click must not say yes to something nobody has read. "No" always
 * works at once.
 */
const READ_FIRST_MS = 500;

function optionIdOf(
  { options }: RequestPermissionRequest,
  ...kinds: PermissionOptionKind[]
): string | undefined {
  return kinds.flatMap(
    (kind) => options.find((option) => option.kind === kind)?.optionId ?? [],
  )[0];
}

function Part({
  label,
  hint,
  children,
}: {
  label: string;
  hint?: string;
  children: ReactNode;
}) {
  return (
    <div className="min-w-0 space-y-1">
      <div className="flex justify-between gap-3 text-muted-foreground text-xs">
        <span className="font-medium">{label}</span>
        {hint ? <span>{hint}</span> : null}
      </div>
      {children}
    </div>
  );
}

function CodeText({ label, value }: { label: string; value: string }) {
  const { t } = useTranslation("chat");
  const { ref, isCut } = useIsCut<HTMLDivElement>();
  return (
    <Part
      label={label}
      hint={
        isCut
          ? t("permissionQuestion.long", { count: value.split("\n").length })
          : undefined
      }
    >
      <ToolDetailsViewport
        ref={ref}
        aria-label={label}
        className="max-h-48 overflow-auto rounded-md bg-muted"
      >
        <pre className="whitespace-pre-wrap break-all p-3 font-mono text-foreground text-xs leading-5">
          {writeOutHidden(value)}
        </pre>
      </ToolDetailsViewport>
    </Part>
  );
}

/**
 * What the step is, and where. The folder stays in sight when the rest has to
 * scroll: the same command can be harmless in one and not in another.
 */
function StepDetails({
  details,
  chatFolder,
}: {
  details: PermissionQuestionDetails;
  chatFolder: string | null;
}) {
  const { t } = useTranslation("chat");
  const { ref, isCut } = useIsCut<HTMLDivElement>();
  const { command, diffs, folder, kind, reasons, rest, title } = details;
  const place = folder ?? chatFolder;
  const saysNothing = kind === "other" && !rest && reasons.length === 0;
  return (
    <>
      <div ref={ref} className="min-h-0 space-y-3 overflow-y-auto pr-1">
        {title ? (
          <Part label={t("permissionQuestion.step")}>
            <p className="break-words text-foreground text-sm">
              {writeOutHidden(title)}
            </p>
          </Part>
        ) : null}
        {reasons.map((reason) => (
          <Part key={reason} label={t("permissionQuestion.reason")}>
            <p className="whitespace-pre-wrap break-words text-foreground text-sm">
              {reason}
            </p>
          </Part>
        ))}
        {saysNothing ? (
          <p className="text-foreground text-sm">
            {t("permissionQuestion.unknown")}
          </p>
        ) : null}
        {command !== null ? (
          <CodeText label={t("permissionQuestion.command")} value={command} />
        ) : null}
        {diffs.map((diff, index) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: one file can come more than once, and the list never changes.
          <FileDiffView key={index} diff={diff} />
        ))}
        {diffs.some(({ oldText }) => oldText === null) ? (
          <p className="text-muted-foreground text-xs">
            {t("permissionQuestion.wholeFile")}
          </p>
        ) : null}
        {rest ? (
          <CodeText label={t("permissionQuestion.rest")} value={rest} />
        ) : null}
      </div>
      {isCut ? (
        <p className="shrink-0 text-muted-foreground text-xs">
          {t("permissionQuestion.moreBelow")}
        </p>
      ) : null}
      {place ? (
        <div className="shrink-0">
          <Part
            label={
              folder
                ? t("permissionQuestion.folder")
                : t("permissionQuestion.chatFolder")
            }
          >
            <p className="break-all font-mono text-foreground text-xs">
              {writeOutHidden(place)}
            </p>
          </Part>
        </div>
      ) : null}
    </>
  );
}

function QuestionButtons({
  request,
  kind,
  harnessId,
}: {
  request: RequestPermissionRequest;
  kind: PermissionQuestionDetails["kind"];
  harnessId: string;
}) {
  const { t } = useTranslation("chat");
  const [shownAt] = useState(() => Date.now());
  const answer = usePermissionQuestionStore((state) => state.answer);
  const withdraw = usePermissionQuestionStore((state) => state.withdraw);
  const once = optionIdOf(request, "allow_once");
  const always = optionIdOf(request, "allow_always");
  const no = optionIdOf(request, "reject_once", "reject_always");

  const isTooSoon = () => Date.now() - shownAt < READ_FIRST_MS;
  const allowProps = (optionId: string) => ({
    // Without this the stray click would leave the focus on the button, and
    // the next Enter would be a yes.
    onMouseDown: (event: MouseEvent) => {
      if (isTooSoon()) event.preventDefault();
    },
    onClick: () => {
      if (!isTooSoon()) answer(request, optionId);
    },
  });

  return (
    <div className="shrink-0 space-y-2 border-border border-t pt-3">
      <div className="flex flex-wrap justify-end gap-2">
        {always ? (
          <Button type="button" variant="ghost" {...allowProps(always)}>
            {t("permissionQuestion.allowAlways")}
          </Button>
        ) : null}
        {once ? (
          <Button type="button" variant="outline" {...allowProps(once)}>
            {t("permissionQuestion.allowOnce")}
          </Button>
        ) : null}
        {/* Always there and the last one: the nearest to the text field, for
            the mouse as well as for the keyboard. */}
        <Button
          type="button"
          variant="outline"
          onClick={() => (no ? answer(request, no) : withdraw(request))}
        >
          {t("permissionQuestion.deny")}
        </Button>
      </div>
      {always ? (
        <p className="text-muted-foreground text-xs">
          {t(`permissionQuestion.always.${alwaysAllowNote(harnessId, kind)}`)}
        </p>
      ) : null}
      {denyEndsTurn(harnessId) ? (
        <p className="text-muted-foreground text-xs">
          {t("permissionQuestion.denyEndsTurn")}
        </p>
      ) : null}
    </div>
  );
}

/**
 * Asks the person whether an agent may do what it wants to do on their
 * computer. Stands above the text field of a chat that is set to ask, for as
 * long as the agent waits. Several questions come one after the other.
 *
 * The text field stays where it is, so that a person can go on writing while
 * they think about it. That is why the question never listens to the keyboard
 * by itself: see {@link useQuestionFocus}.
 *
 * It says what the agent says, all of it, and says so when the agent does not
 * tell. It does not judge whether a step is dangerous.
 */
export function PermissionQuestionPanel({ sessionId }: { sessionId: string }) {
  const { t } = useTranslation("chat");
  const titleId = useId();
  const questions = usePermissionQuestionStore(
    (state) => state.questionsBySessionId[sessionId],
  );
  const session = useChatSessionStore((state) =>
    state.sessions.find((candidate) => candidate.id === sessionId),
  );
  const question = questions?.[0];
  const focus = useQuestionFocus(question?.id ?? null);
  const details = useMemo(
    () => (question ? getPermissionQuestionDetails(question.request) : null),
    [question],
  );
  if (!question || !details) return null;

  const harnessId = session?.executionTarget?.harnessId ?? "goose";
  const agent =
    getCatalogEntry(harnessId)?.displayName ?? t("permissionQuestion.agent");
  const files = new Set(details.diffs.map(({ path }) => path)).size;
  const title =
    details.kind === "command"
      ? t("permissionQuestion.title.command", { agent })
      : details.kind === "change"
        ? t("permissionQuestion.title.change", { agent, count: files })
        : t("permissionQuestion.title.other", { agent });
  const others = questions.length - 1;

  return (
    <section
      key={question.id}
      ref={focus.ref}
      onFocus={focus.onFocus}
      tabIndex={-1}
      aria-labelledby={titleId}
      data-testid="permission-question"
      className="mb-2 flex max-h-[min(70vh,36rem)] flex-col gap-3 rounded-lg border border-border bg-card p-4 shadow-[var(--shadow-chat)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      <p className="sr-only" role="alert">
        {title}
      </p>
      <div className="flex shrink-0 items-baseline justify-between gap-3">
        <h2
          id={titleId}
          className="font-display font-semibold text-base text-foreground"
        >
          {title}
        </h2>
        {others > 0 ? (
          <span className="shrink-0 text-muted-foreground text-xs">
            {t("permissionQuestion.more", { count: others })}
          </span>
        ) : null}
      </div>
      <StepDetails details={details} chatFolder={session?.workingDir ?? null} />
      <QuestionButtons
        request={question.request}
        kind={details.kind}
        harnessId={harnessId}
      />
    </section>
  );
}
