import { useId } from "react";
import { useLoadModels } from "../../models/ModelPicker";
import { useModels } from "../../models/useModels";
import { ErrorText } from "../../workflows/fields";
import {
  AgentSelect,
  ROLES,
  useGoneNote,
  useHqModel,
  withModel,
} from "../AgentSelect";
import { Muted, Section, useAction } from "../parts";
import type { Product } from "../types";
import { productApi } from "../useProducts";
import { Row, useWhoDecides } from "./pieces";

/** Which model does what for this product. Only models of accounts with a key in HQ can
    be picked: somebody's own Claude or ChatGPT plan signs in a person, and the work here
    is done by a server while nobody is there. */
export function AgentsCard({ product }: { product: Product }) {
  const error = useLoadModels();
  const who = useWhoDecides(product);
  const pick = product.mayDecide
    ? "Pick from every AI account that is connected in Settings, under AI subscriptions. One change can have its own, under Options on its plan."
    : `To change one, ask ${who}.`;
  const none = useModels(
    (s) => s.providers.length > 0 && !s.providers.some((p) => p.connected),
  );
  return (
    <Section title="Agents">
      <Muted className="block">
        {none
          ? "No AI account is connected. An admin can add one in Settings, under AI subscriptions."
          : pick}
      </Muted>
      <div>
        {ROLES.map((role) => (
          <AgentRow key={role.id} product={product} role={role} />
        ))}
      </div>
      <ErrorText>{error}</ErrorText>
    </Section>
  );
}

function AgentRow({
  product,
  role,
}: {
  product: Product;
  role: (typeof ROLES)[number];
}) {
  const id = useId();
  const hqPick = withModel("HQ's pick", useHqModel());
  const { error, run } = useAction();
  const picked = product.settings.agents[role.id] ?? null;
  const gone = useGoneNote(picked);
  const may = product.mayDecide;
  return (
    <Row
      title={may ? <label htmlFor={id}>{role.name}</label> : role.name}
      help={role.help}
      end={
        may ? (
          <AgentSelect
            id={id}
            value={picked}
            automaticLabel={hqPick}
            onChange={(next) =>
              void run(() => productApi.pickAgent(product.id, role.id, next))
            }
          />
        ) : (
          <span className="text-sm">{picked?.model.name ?? hqPick}</span>
        )
      }
    >
      {gone && <Muted className="block">{gone}</Muted>}
      <ErrorText>{error}</ErrorText>
    </Row>
  );
}
