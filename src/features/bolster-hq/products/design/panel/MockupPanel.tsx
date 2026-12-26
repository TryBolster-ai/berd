import { FaIcon } from "../../../components/FaIcon";
import { ErrorText } from "../../../workflows/fields";
import {
  ChangeStatusPill,
  clock,
  day,
  Muted,
  Pill,
  useAction,
} from "../../parts";
import type { Change, DesignSystem, Mockup, ProductDetail } from "../../types";
import { openProduct, productApi } from "../../useProducts";
import { SystemSelect } from "../SystemSelect";
import { PanelPart } from "./PanelPart";

/** The mock-up that is open: why it was drawn, what it is drawn with and what it looked
    like before. */
export function MockupPanel({
  detail,
  versions,
  shown,
  systems,
  isBeside,
  onShowVersion,
  onLookCloser,
  onBuildInCode,
}: {
  detail: ProductDetail;
  /** Newest first. */
  versions: Mockup[];
  /** The version on the canvas. */
  shown: Mockup;
  systems: DesignSystem[];
  /** Beside the conversation of its change, so there is no way to the change. */
  isBeside: boolean;
  onShowVersion: (mockup: Mockup) => void;
  onLookCloser: () => void;
  /** Hands this mock-up directly to the coding agent to implement in the codebase. */
  onBuildInCode?: (mockup: Mockup) => void;
}) {
  const { product } = detail;
  const [newest] = versions;
  const change = detail.changes.find((c) => c.id === newest.changeId);
  return (
    <>
      <div className="flex items-start gap-2">
        <h2 className="b-h text-base flex-1 min-w-0 break-words">
          {newest.title}
        </h2>
        <button
          type="button"
          onClick={onLookCloser}
          aria-label="Look closer"
          title="Look closer"
          className="b-icon-btn b-hover-btn -mt-0.5"
          style={{ color: "var(--b-pitch-600)" }}
        >
          <FaIcon name="zoomIn" className="w-4 h-4" />
        </button>
      </div>
      {newest.turnedDown && (
        <div className="mt-1">
          <Pill>Turned down</Pill>
        </div>
      )}
      {change ? (
        <PartOfChange
          change={change}
          turnedDown={newest.turnedDown}
          mayDecide={product.mayDecide}
          leadsThere={!isBeside}
        />
      ) : (
        <Muted className="block mt-1">
          An idea. It is not part of a plan yet
        </Muted>
      )}
      {onBuildInCode && !shown.turnedDown && (
        <div className="mt-3">
          <button
            type="button"
            onClick={() => onBuildInCode(shown)}
            className="b-btn b-btn-bolster w-full justify-center"
          >
            Build in code
          </button>
        </div>
      )}
      <DrawnWith productId={product.id} mockup={newest} systems={systems} />
      <PanelPart title="Versions">
        <ul className="-mx-2">
          {versions.map((version) => (
            <li key={version.id}>
              <button
                type="button"
                onClick={() => onShowVersion(version)}
                aria-pressed={version.id === shown.id}
                className="w-full flex items-start gap-3 px-2 py-1.5 rounded-(--b-radius) text-xs text-left b-hover-btn"
                style={{
                  color: "var(--b-pitch)",
                  background:
                    version.id === shown.id && versions.length > 1
                      ? "var(--b-selected-bg)"
                      : undefined,
                }}
              >
                <span className="w-14 shrink-0 font-medium whitespace-nowrap">
                  Version {version.version}
                </span>
                <span className="flex-1 min-w-0 break-words">
                  {version.note}
                </span>
                <Muted className="whitespace-nowrap">
                  {when(version.createdAt)}
                </Muted>
              </button>
            </li>
          ))}
        </ul>
        {shown.id !== newest.id && (
          <Muted className="block">
            You are looking at version {shown.version}. Changes start from the
            newest one.
          </Muted>
        )}
      </PanelPart>
      {product.mayDecide && <TurnDown productId={product.id} mockup={newest} />}
    </>
  );
}

const when = (iso: string) =>
  new Date(iso).toDateString() === new Date().toDateString()
    ? clock(iso)
    : day(iso);

/** The change a mock-up was drawn for, and its buttons while it is a plan. One that was
    turned down is not what Build it would build, so it only leads to the change. */
function PartOfChange({
  change,
  turnedDown,
  mayDecide,
  leadsThere,
}: {
  change: Change;
  turnedDown: boolean;
  mayDecide: boolean;
  leadsThere: boolean;
}) {
  const { busy, error, run } = useAction();
  const isPlan = change.status === "plan" && !turnedDown;
  const why = !turnedDown && (change.plan?.why || change.problem);
  return (
    <div className="mt-1 space-y-3">
      <Muted className="block">
        {turnedDown
          ? "Drawn for"
          : isPlan
            ? "Part of the plan"
            : "Part of the change"}
        : {change.title}
      </Muted>
      {why && (
        <p className="text-sm" style={{ color: "var(--b-body)" }}>
          {why}
        </p>
      )}
      {isPlan && mayDecide ? (
        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            disabled={busy}
            onClick={() => run(() => productApi.buildIt(change))}
            className="b-btn b-btn-bolster"
          >
            Build it
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => run(() => productApi.drop(change))}
            className="b-btn b-btn-secondary"
          >
            Not now
          </button>
        </div>
      ) : (
        <div className="flex items-center gap-2">
          <ChangeStatusPill change={change} />
          {leadsThere && (
            <button
              type="button"
              onClick={() =>
                openProduct(change.productId, {
                  tab: "work",
                  changeId: change.id,
                })
              }
              className="b-btn b-btn-ghost"
            >
              Open the change
            </button>
          )}
        </div>
      )}
      <ErrorText>{error}</ErrorText>
    </div>
  );
}

function DrawnWith({
  productId,
  mockup,
  systems,
}: {
  productId: string;
  mockup: Mockup;
  systems: DesignSystem[];
}) {
  const { busy, error, run } = useAction();
  return (
    <PanelPart
      title="Drawn with"
      end={
        <SystemSelect
          label="Design system"
          systems={systems}
          value={mockup.systemId}
          disabled={busy}
          onChange={(systemId) =>
            run(() =>
              productApi.updateMockup(productId, mockup.seriesId, {
                systemId,
              }),
            )
          }
        />
      }
    >
      <Muted className="block">
        Pick another design system to see this mock-up in it. Nothing changes
        for customers.
      </Muted>
      <ErrorText>{error}</ErrorText>
    </PanelPart>
  );
}

/** Turned down is not removed: it moves out of the way, and can come back. */
function TurnDown({
  productId,
  mockup,
}: {
  productId: string;
  mockup: Mockup;
}) {
  const { busy, error, run } = useAction();
  return (
    <div className="mt-3 -mx-2">
      <button
        type="button"
        disabled={busy}
        onClick={() =>
          run(() =>
            productApi.updateMockup(productId, mockup.seriesId, {
              turnedDown: !mockup.turnedDown,
            }),
          )
        }
        className={`b-btn ${mockup.turnedDown ? "b-btn-secondary" : "b-btn-ghost"}`}
      >
        {mockup.turnedDown ? "Bring back" : "Turn down"}
      </button>
      <ErrorText>{error}</ErrorText>
    </div>
  );
}
