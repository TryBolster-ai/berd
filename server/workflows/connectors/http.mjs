import { WorkflowError } from "../errors.mjs";

/**
 * Any service without its own connector: call its HTTP API, or let it call in.
 *
 * Requests stay under the connection's base address, whatever a step's path
 * works out to, so a workflow cannot send the stored secret somewhere else.
 */
export function urlWithinBase(baseUrl, path) {
  const base = new URL(baseUrl.endsWith("/") ? baseUrl : `${baseUrl}/`);
  const target = new URL(String(path ?? "").replace(/^\/+/, ""), base);
  if (
    target.origin !== base.origin ||
    !target.pathname.startsWith(base.pathname)
  ) {
    throw new WorkflowError(
      "The path must stay under the connection's address",
    );
  }
  return target.toString();
}

export const http = {
  id: "http",
  name: "HTTP and webhooks",
  description: "Call any HTTP API, or start a workflow from any other tool.",
  connection: {
    fields: [
      {
        key: "baseUrl",
        label: "Base address",
        type: "text",
        placeholder: "https://api.example.com/v1",
      },
      {
        key: "headerName",
        label: "Secret header",
        type: "text",
        placeholder: "Authorization",
      },
    ],
    secret: {
      label: "API key",
      help: "Sent as a bearer token, or as-is when you name another header.",
    },
    validate(config) {
      if (!config.baseUrl) return;
      let url;
      try {
        url = new URL(config.baseUrl);
      } catch {
        throw new WorkflowError("The base address is not a valid URL");
      }
      if (url.protocol !== "https:")
        throw new WorkflowError("The base address must start with https://");
    },
    vault: (config) => {
      const custom =
        config.headerName && !/^authorization$/i.test(config.headerName);
      return {
        allowedDomains: config.baseUrl
          ? [new URL(config.baseUrl).hostname]
          : [],
        injectMode: custom ? "header" : "bearer",
        headerName: custom ? config.headerName : "Authorization",
      };
    },
    webhookHelp:
      "Send JSON to this address with POST. Keep it private: anyone who has it can start the workflow.",
  },
  triggers: [
    {
      id: "received",
      name: "Webhook received",
      config: [],
      outputs: ["any field in the JSON you send"],
    },
  ],
  actions: [
    {
      id: "request",
      name: "Send a request",
      input: [
        {
          key: "method",
          label: "Method",
          type: "select",
          options: ["GET", "POST", "PUT", "PATCH", "DELETE"],
          required: true,
        },
        { key: "path", label: "Path", type: "text", required: true },
        { key: "body", label: "JSON body", type: "values" },
      ],
      outputs: ["status", "body"],
      async run({ input, connection, request }) {
        if (!connection.config.baseUrl)
          throw new WorkflowError("This connection has no base address");
        const hasBody = !["GET", "DELETE"].includes(input.method);
        const body = await request({
          method: input.method,
          url: urlWithinBase(connection.config.baseUrl, input.path),
          headers: hasBody ? { "Content-Type": "application/json" } : {},
          body: hasBody ? (input.body ?? {}) : undefined,
        });
        return { status: "ok", body };
      },
    },
  ],
  webhook: {
    /* Most tools cannot sign requests, so the unguessable address is the key. */
    unsigned: true,
    verify: () => true,
    parse: ({ body, headers }) => [
      {
        type: "received",
        deliveryId: headers["idempotency-key"] ?? null,
        data: body && typeof body === "object" ? body : { value: body },
      },
    ],
  },
};
