import { useState } from "react";
import { ErrorText } from "../../workflows/fields";
import { Muted, Picture, Pill, plural, useAction } from "../parts";
import type { MustKeep, ProductDetail, Screen } from "../types";
import { openProduct, productApi } from "../useProducts";
import { EditKeep } from "./KeepDialog";
import { useCanRead } from "./NorthStarDialog";
import { BusyLine, Button, Row } from "./pieces";
import { Step, type StepProps, WaitsForDecider } from "./SetupSteps";

/** The last step: it reads the code and drafts the must-keeps and the screens. A person
    then reads the must-keeps one by one, because each of them will stop changes. There is
    no button to confirm them all, on purpose. */
export function BaselineStep({ detail, done, waitsFor, main }: StepProps) {
  const { product, setup } = detail;
  const { busy, error, run } = useAction();
  const canRead = useCanRead(detail);
  const unread = unreadOf(detail);
  return (
    <Step
      number={4}
      title="Write down what exists today"
      help="The baseline that every later change is compared with. Read from the code."
      pill={
        unread.length > 0 && (
          <Pill tone="you">Read {plural(unread.length, "line")}</Pill>
        )
      }
      done={done}
      waitsFor={waitsFor}
    >
      {setup.baseline === "working" ? (
        <BusyLine>
          Reading the code. It goes on when you leave this page
        </BusyLine>
      ) : setup.baseline === "todo" ? (
        product.mayDecide ? (
          <div className="space-y-2">
            <Button
              kind={main ? "main" : "second"}
              disabled={busy || !canRead}
              onClick={() => run(() => productApi.writeBaseline(product.id))}
            >
              Read the code and write it down
            </Button>
            <ErrorText>{error}</ErrorText>
          </div>
        ) : (
          <WaitsForDecider detail={detail} />
        )
      ) : (
        <div>
          <SpecRow detail={detail} unread={unread} main={main} />
          <DesignRow detail={detail} />
        </div>
      )}
    </Step>
  );
}

const unreadOf = (detail: ProductDetail) =>
  detail.keeps.filter((k) => !k.confirmedAt && !k.droppedAt);

function SpecRow({
  detail,
  unread,
  main,
}: {
  detail: ProductDetail;
  unread: MustKeep[];
  main: boolean;
}) {
  const { product } = detail;
  const [reading, setReading] = useState(false);
  const confirmed = detail.keeps.filter(
    (k) => k.confirmedAt && !k.droppedAt,
  ).length;
  const total = confirmed + unread.length;
  const mayRead = product.mayDecide && unread.length > 0;
  return (
    <Row
      icon="shield"
      title="Spec"
      help={
        total === 0
          ? "It found nothing that must stay. Add the first must-keep on the Spec tab."
          : `${plural(total, "must-keep")}: ${confirmed} confirmed and ${unread.length} to read`
      }
      end={
        mayRead ? (
          <Button
            kind={main && !reading ? "main" : "second"}
            aria-expanded={reading}
            onClick={() => setReading((v) => !v)}
          >
            {reading ? "Close" : "Read and confirm"}
          </Button>
        ) : (
          <Button
            kind="quiet"
            onClick={() => openProduct(product.id, { tab: "spec" })}
          >
            See the spec
          </Button>
        )
      }
    >
      {mayRead && reading && (
        <ul className="sm:pl-8">
          {unread.map((keep) => (
            <UnreadKeep key={keep.id} productId={product.id} keep={keep} />
          ))}
        </ul>
      )}
    </Row>
  );
}

function UnreadKeep({
  productId,
  keep,
}: {
  productId: string;
  keep: MustKeep;
}) {
  const { busy, error, run } = useAction();
  return (
    <li
      className="py-3 space-y-2"
      style={{ borderTop: "1px solid var(--b-line-card)" }}
    >
      <div className="break-words">
        <p className="text-sm font-medium" style={{ color: "var(--b-pitch)" }}>
          {keep.text}
        </p>
        {[keep.place, keep.why].filter(Boolean).map((line) => (
          <Muted key={line} className="block mt-0.5">
            {line}
          </Muted>
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Button
          disabled={busy}
          onClick={() => run(() => productApi.confirmKeep(productId, keep.id))}
        >
          Yes, keep it
        </Button>
        <Button
          kind="quiet"
          disabled={busy}
          onClick={() => run(() => productApi.removeKeep(productId, keep.id))}
        >
          Not one, remove it
        </Button>
        <EditKeep productId={productId} keep={keep} />
      </div>
      <ErrorText>{error}</ErrorText>
    </li>
  );
}

/** How many screens fit in one row of the card. */
const SHOWN = 3;

function DesignRow({ detail }: { detail: ProductDetail }) {
  const { product, screens } = detail;
  const pictured = screens.filter((s) => s.desktopPicture || s.phonePicture);
  return (
    <Row
      icon="image"
      title="Design"
      help={
        screens.length === 0
          ? "It found no screens. Add the first one on the Design tab."
          : pictured.length === screens.length
            ? "Every screen as it is now"
            : "Every screen it found, drawn from the code until you add a picture"
      }
      end={
        <Button
          kind="quiet"
          onClick={() => openProduct(product.id, { tab: "design" })}
        >
          {screens.length > 1
            ? `See all ${screens.length} screens`
            : "Open the design"}
        </Button>
      }
    >
      {/* Without a picture there is nothing to show small, and a grey box says less than
          the names do. */}
      {pictured.length > 0 ? (
        <ul className="grid gap-4 sm:grid-cols-3">
          {pictured.slice(0, SHOWN).map((screen) => (
            <SmallScreen key={screen.id} screen={screen} />
          ))}
        </ul>
      ) : (
        screens.length > 0 && (
          <p className="text-xs leading-5 sm:pl-8 break-words">
            {screens.map((s) => s.name).join(", ")}
          </p>
        )
      )}
    </Row>
  );
}

function SmallScreen({ screen }: { screen: Screen }) {
  const pictures = [
    { id: screen.desktopPicture, on: "desktop", width: "flex-[3]" },
    { id: screen.phonePicture, on: "phone", width: "flex-[2]" },
  ];
  return (
    <li className="space-y-1.5 min-w-0">
      <div className="flex gap-2 h-28">
        {pictures.map(
          ({ id, on, width }) =>
            id && (
              <div
                key={on}
                className={`${width} min-w-0 overflow-hidden rounded-(--b-radius)`}
                style={{
                  border: "1px solid var(--b-line-card)",
                  background: "var(--b-page)",
                }}
              >
                <Picture
                  id={id}
                  alt={`${screen.name} on a ${on}`}
                  className="w-full h-full object-cover object-top"
                />
              </div>
            ),
        )}
      </div>
      <p
        className="text-xs font-medium truncate"
        style={{ color: "var(--b-pitch)" }}
      >
        {screen.name}
      </p>
    </li>
  );
}
