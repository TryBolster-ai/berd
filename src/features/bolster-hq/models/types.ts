/** Which model runs, and why, from server/models/catalog.mjs. */
export interface ModelInUse {
  /** What a person picked, or null when HQ picks. */
  picked: { id: string; name: string } | null;
  /** The picked model is gone, so another one stands in. */
  missing: boolean;
  using: ModelSummary & { retiring: boolean; retiresAt: string | null };
}

export interface ModelSummary {
  id: string;
  name: string;
}

/** A model of one AI account. */
export interface PickedModel {
  provider: string;
  model: ModelSummary;
}

export interface ModelProvider extends ModelInUse {
  id: string;
  label: string;
  connected: boolean;
  checkedAt: string | null;
  error: string | null;
  models: (ModelSummary & { retiring: boolean; preview: boolean })[];
  /** What HQ uses when nobody picks. */
  automatic: ModelSummary;
}

export interface ModelSettings {
  providers: ModelProvider[];
  agents: Record<string, ModelInUse & { provider: string }>;
}
