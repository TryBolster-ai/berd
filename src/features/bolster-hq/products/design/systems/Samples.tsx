import type { CSSProperties, ReactNode } from "react";
import type { SystemValues } from "../../types";
import { systemStyle } from "./systemCss";

/* Drawn with the open design system's values and never with HQ's own, so that what is
   seen here is what a mock-up gets. Nothing in it can be pressed. */

const BUTTON: CSSProperties = {
  display: "inline-flex",
  alignItems: "center",
  height: "var(--shape-button-height)",
  padding: "0 12px",
  borderRadius: "var(--shape-button-corner)",
  fontSize: "var(--type-small)",
  fontWeight: 500,
};
const MAIN: CSSProperties = {
  ...BUTTON,
  background: "var(--colour-button)",
  color: "var(--colour-button-text)",
};
const PILL: CSSProperties = {
  padding: "2px 8px",
  borderRadius: 999,
  fontSize: "var(--type-small)",
  fontWeight: 500,
};

/** The page of a design system, in light or dark, with a card on it. */
function OnACard({
  values,
  dark,
  children,
}: {
  values: SystemValues;
  dark: boolean;
  children: ReactNode;
}) {
  return (
    <div
      role="img"
      aria-label={dark ? "Sample in dark" : "Sample in light"}
      className="min-w-0 p-3 rounded-(--b-radius)"
      style={{
        ...systemStyle(values, dark),
        background: "var(--colour-page)",
        color: "var(--colour-text)",
        border: "1px solid var(--b-line-card)",
        fontFamily: "var(--type-font)",
        fontSize: "var(--type-body)",
      }}
    >
      <div
        className="h-full space-y-2 overflow-hidden"
        style={{
          background: "var(--colour-card)",
          border: "1px solid var(--colour-line)",
          borderRadius: "var(--shape-card-corner)",
          padding: "min(var(--shape-card-padding), 24px)",
        }}
      >
        {children}
      </div>
    </div>
  );
}

const Title = ({ children }: { children: ReactNode }) => (
  <p
    style={{
      fontFamily: "var(--type-heading-font)",
      fontSize: "var(--type-card-title)",
      fontWeight: 500,
    }}
  >
    {children}
  </p>
);

const Small = ({ children }: { children: ReactNode }) => (
  <p
    style={{ fontSize: "var(--type-small)", color: "var(--colour-muted-text)" }}
  >
    {children}
  </p>
);

/** A small card, to see one colour before and after it changes. */
export function CardSample({ values }: { values: SystemValues }) {
  return (
    <div className="grid grid-cols-2 gap-2">
      {[false, true].map((dark) => (
        <OnACard key={String(dark)} values={values} dark={dark}>
          <Title>Title</Title>
          <Small>A smaller line</Small>
          <span style={MAIN}>Open</span>
        </OnACard>
      ))}
    </div>
  );
}

const PILLS = [
  ["Plain", "var(--colour-fill)", "var(--colour-muted-text)"],
  ["Info", "var(--colour-accent-fill)", "var(--colour-accent)"],
  ["Warning", "var(--colour-warning-fill)", "var(--colour-warning)"],
  ["Problem", "var(--colour-danger-fill)", "var(--colour-danger)"],
] as const;

/** Buttons, pills and a field on a card, in light and in dark. */
export function PartsSample({ values }: { values: SystemValues }) {
  return (
    <div className="grid gap-3 @lg:grid-cols-2">
      {[false, true].map((dark) => (
        <OnACard key={String(dark)} values={values} dark={dark}>
          <Title>Card title</Title>
          <p>Body text on a card</p>
          <Small>Labels, dates and hints</Small>
          <div className="flex flex-wrap gap-2 pt-1">
            <span style={MAIN}>Main</span>
            <span style={{ ...BUTTON, background: "var(--colour-fill)" }}>
              Second
            </span>
            <span style={{ ...BUTTON, color: "var(--colour-accent)" }}>
              Link
            </span>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {PILLS.map(([name, background, color]) => (
              <span key={name} style={{ ...PILL, background, color }}>
                {name}
              </span>
            ))}
          </div>
          <div
            className="px-3 py-1.5"
            style={{
              border: "1px solid var(--colour-input-line)",
              borderRadius: "var(--shape-input-corner)",
              color: "var(--colour-muted-text)",
            }}
          >
            A field
          </div>
        </OnACard>
      ))}
    </div>
  );
}

/** What stands for a design system in the list. */
export function SystemThumb({
  values,
  dark,
}: {
  values: SystemValues;
  dark: boolean;
}) {
  return (
    <div
      aria-hidden="true"
      className="w-16 h-16 shrink-0 p-2 rounded-(--b-radius)"
      style={{
        ...systemStyle(values, dark),
        background: "var(--colour-page)",
        border: "1px solid var(--b-line-card)",
      }}
    >
      <div
        className="h-full p-1.5 flex flex-col justify-between rounded-[4px]"
        style={{
          background: "var(--colour-card)",
          color: "var(--colour-text)",
        }}
      >
        <span
          className="text-base leading-none font-medium"
          style={{ fontFamily: "var(--type-heading-font)" }}
        >
          Aa
        </span>
        <span className="flex items-center gap-1">
          <span
            className="w-4 h-2 rounded-[2px]"
            style={{ background: "var(--colour-button)" }}
          />
          <span
            className="w-2 h-2 rounded-full"
            style={{ background: "var(--colour-accent)" }}
          />
        </span>
      </div>
    </div>
  );
}
