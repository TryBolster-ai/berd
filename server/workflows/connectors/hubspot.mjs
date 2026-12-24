import crypto from "node:crypto";
import { WorkflowError } from "../errors.mjs";

const API = "https://api.hubapi.com";
const MAX_WEBHOOK_AGE_MS = 5 * 60_000;

const call = (request, method, path, body) =>
  request({
    method,
    url: `${API}${path}`,
    headers: { "Content-Type": "application/json" },
    body,
  });

const withoutEmpty = (properties) =>
  Object.fromEntries(
    Object.entries(properties).filter(([, v]) => v !== undefined && v !== ""),
  );

export const hubspot = {
  id: "hubspot",
  name: "HubSpot",
  description: "Create tickets, look up contacts, and react to CRM changes.",
  connection: {
    fields: [],
    secret: {
      label: "Private app token",
      help: "Needs the tickets and contacts scopes you plan to use.",
      required: true,
    },
    webhookSecret: {
      label: "Client secret",
      help: "From the private app's Auth tab. Only needed to receive changes from HubSpot.",
    },
    vault: () => ({ allowedDomains: ["api.hubapi.com"], injectMode: "bearer" }),
    webhookHelp:
      "Set this as the target URL in the private app's webhooks tab.",
  },
  /** Needs no scope, so it says only whether the token is a real one. */
  check: (request) => call(request, "GET", "/account-info/v3/details"),
  triggers: [
    {
      id: "object.changed",
      name: "Record created or changed",
      config: [
        {
          key: "event",
          label: "Event type",
          type: "text",
          placeholder: "contact.creation",
        },
      ],
      outputs: ["event", "objectId", "property", "value"],
      matches: (config, data) => !config.event || config.event === data.event,
    },
  ],
  actions: [
    {
      id: "create_ticket",
      name: "Create a ticket",
      input: [
        { key: "subject", label: "Subject", type: "text", required: true },
        { key: "content", label: "Description", type: "textarea" },
        {
          key: "priority",
          label: "Priority",
          type: "select",
          options: ["LOW", "MEDIUM", "HIGH"],
        },
        {
          key: "stage",
          label: "Pipeline stage ID",
          type: "text",
          required: true,
          placeholder: "1",
        },
        { key: "contactId", label: "Contact ID", type: "text" },
      ],
      outputs: ["id"],
      async run({ input, request }) {
        const ticket = await call(request, "POST", "/crm/v3/objects/tickets", {
          properties: withoutEmpty({
            subject: input.subject,
            content: input.content,
            hs_ticket_priority: input.priority,
            hs_pipeline_stage: input.stage,
          }),
          ...(input.contactId
            ? {
                associations: [
                  {
                    to: { id: String(input.contactId) },
                    types: [
                      {
                        associationCategory: "HUBSPOT_DEFINED",
                        associationTypeId: 16,
                      },
                    ],
                  },
                ],
              }
            : {}),
        });
        return { id: ticket.id };
      },
    },
    {
      id: "find_contact",
      name: "Find a contact by email",
      input: [{ key: "email", label: "Email", type: "text", required: true }],
      outputs: ["id", "name", "company", "email"],
      /** No match gives empty values, so later steps can test for one. */
      async run({ input, request }) {
        const res = await call(
          request,
          "POST",
          "/crm/v3/objects/contacts/search",
          {
            limit: 1,
            properties: ["firstname", "lastname", "company", "email"],
            filterGroups: [
              {
                filters: [
                  {
                    propertyName: "email",
                    operator: "EQ",
                    value: String(input.email).trim(),
                  },
                ],
              },
            ],
          },
        );
        const found = res.results?.[0];
        const p = found?.properties ?? {};
        return {
          id: found?.id ?? "",
          name: [p.firstname, p.lastname].filter(Boolean).join(" "),
          company: p.company ?? "",
          email: p.email ?? "",
        };
      },
    },
    {
      id: "update_record",
      name: "Update a record",
      input: [
        {
          key: "objectType",
          label: "Record type",
          type: "select",
          options: ["contacts", "companies", "deals", "tickets"],
          required: true,
        },
        { key: "id", label: "Record ID", type: "text", required: true },
        {
          key: "properties",
          label: "Properties",
          type: "values",
          required: true,
        },
      ],
      outputs: ["id"],
      async run({ input, request }) {
        if (!/^\d+$/.test(String(input.id)))
          throw new WorkflowError("The HubSpot record ID must be a number");
        const res = await call(
          request,
          "PATCH",
          `/crm/v3/objects/${input.objectType}/${input.id}`,
          { properties: input.properties },
        );
        return { id: res.id };
      },
    },
  ],
  webhook: {
    /** HubSpot's v3 signature. Old requests are refused so none can be replayed. */
    verify({ rawBody, headers, secret, url, method }) {
      const timestamp = String(headers["x-hubspot-request-timestamp"] ?? "");
      if (!(Math.abs(Date.now() - Number(timestamp)) < MAX_WEBHOOK_AGE_MS))
        return false;
      const expected = crypto
        .createHmac("sha256", secret)
        .update(`${method}${url}${rawBody}${timestamp}`)
        .digest();
      const given = Buffer.from(
        String(headers["x-hubspot-signature-v3"] ?? ""),
        "base64",
      );
      return (
        given.length === expected.length &&
        crypto.timingSafeEqual(given, expected)
      );
    },
    parse({ body }) {
      return (Array.isArray(body) ? body : [body]).map((e) => ({
        type: "object.changed",
        deliveryId: e.eventId ? `${e.eventId}:${e.subscriptionId ?? ""}` : null,
        data: {
          event: String(e.subscriptionType ?? ""),
          objectId: e.objectId ?? "",
          property: e.propertyName ?? "",
          value: e.propertyValue ?? "",
        },
      }));
    },
  },
};
