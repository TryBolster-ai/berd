/* What the server says about apps. It is described in server/apps/index.mjs. */

interface SecretSpec {
  label: string;
  help?: string;
  required?: boolean;
}

export interface AppForm {
  fields: {
    key: string;
    label: string;
    placeholder?: string;
    required?: boolean;
  }[];
  secret: SecretSpec | null;
  webhookSecret: SecretSpec | null;
}

/** Where an app sends things to. */
export interface AppAddress {
  name: string;
  url: string;
  help?: string;
  /** What to send, when the other side has to be written by somebody. */
  example?: unknown;
}

export interface AppConnection {
  id: string;
  name: string;
  createdAt: string | null;
  createdBy: string | null;
  usedAt: string | null;
  /** Set where the server was started, so it cannot be changed here. */
  fixed: boolean;
  status: "on" | "waiting" | "broken";
  note: string | null;
  /** Empty for everybody but admins. */
  addresses: AppAddress[];
}

/** An app that HQ can be connected to. */
export interface OutsideApp {
  id: string;
  name: string;
  description: string;
  /** What to fill in to connect it, or null when a page in Settings does that. */
  form: AppForm | null;
  many: boolean;
  settings: "members" | "storage" | null;
  connections: AppConnection[];
}
