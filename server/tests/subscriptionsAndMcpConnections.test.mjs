import assert from "node:assert/strict";
import { after, afterEach, before, beforeEach, test } from "node:test";
import { startServer } from "./helpers.mjs";
import { beginAgain } from "./productCalls.mjs";

const realFetch = globalThis.fetch;
let hq;
let fakeRemote;

function makeJwt(claims) {
  const encode = (obj) =>
    Buffer.from(JSON.stringify(obj))
      .toString("base64")
      .replace(/\+/g, "-")
      .replace(/\//g, "_")
      .replace(/=+$/g, "");
  return `${encode({ alg: "none", typ: "JWT" })}.${encode(claims)}.sig`;
}

before(() => {
  globalThis.fetch = async (url, init = {}) => {
    const parsed = new URL(url);
    if (parsed.hostname === "127.0.0.1") return realFetch(url, init);
    return fakeRemote(parsed, init);
  };
});

after(() => {
  globalThis.fetch = realFetch;
});

beforeEach(async () => {
  fakeRemote = async (parsed) => {
    throw new Error(`Unexpected external fetch to ${parsed.href}`);
  };
  hq = await startServer();
  await beginAgain(hq);
});

afterEach(async () => {
  await hq.close();
});

test("stores Anthropic, OpenAI, and Google Gemini subscription OAuth tokens centrally in the existing Vault and proxies agent calls", async () => {
  let openaiRefreshed = 0;

  fakeRemote = async (parsed, init) => {
    const bodyText = Buffer.isBuffer(init.body)
      ? init.body.toString("utf8")
      : init.body
        ? String(init.body)
        : "";

    // 1. Anthropic OAuth token exchange + model list + messages SSE
    if (parsed.href === "https://console.anthropic.com/v1/oauth/token") {
      const json = JSON.parse(bodyText);
      assert.equal(json.grant_type, "authorization_code");
      assert.ok(json.code_verifier);
      return Response.json({
        access_token: "sk-ant-oat01-claude-sub-token",
        refresh_token: "sk-ant-ort01-claude-refresh",
        expires_in: 28800,
      });
    }
    if (
      parsed.hostname === "api.anthropic.com" &&
      parsed.pathname === "/v1/models"
    ) {
      // Simulate consumer OAuth token returning 403 on /v1/models -> falls back to subscription models.
      return new Response("forbidden", { status: 403 });
    }
    if (
      parsed.hostname === "api.anthropic.com" &&
      parsed.pathname === "/v1/messages"
    ) {
      assert.equal(
        init.headers.Authorization,
        "Bearer sk-ant-oat01-claude-sub-token",
      );
      assert.match(String(init.headers["anthropic-beta"]), /oauth-2025-04-20/);
      const reqJson = JSON.parse(bodyText);
      assert.ok(
        Array.isArray(reqJson.system) &&
          reqJson.system[0].text.includes("You are Claude Code"),
      );
      return new Response(
        'data: {"type":"content_block_delta","delta":{"text":"Claude subscription works!"}}\n\ndata: {"type":"message_delta","usage":{"input_tokens":12,"output_tokens":6}}\n\n',
        {
          status: 200,
          headers: { "content-type": "text/event-stream" },
        },
      );
    }

    // 2. OpenAI ChatGPT subscription OAuth exchange + refresh + Codex Responses SSE
    if (parsed.href === "https://auth.openai.com/oauth/token") {
      const params = new URLSearchParams(bodyText);
      if (params.get("grant_type") === "refresh_token") {
        openaiRefreshed += 1;
        return Response.json({
          access_token: "openai-sub-refreshed-token",
          refresh_token: "openai-sub-refresh-2",
          id_token: makeJwt({
            chatgpt_account_id: "acct_bolster_123",
            email: "mike@bolsterbuilt.com",
          }),
          expires_in: 3600,
        });
      }
      return Response.json({
        access_token: "openai-sub-initial-token",
        refresh_token: "openai-sub-refresh-1",
        id_token: makeJwt({
          chatgpt_account_id: "acct_bolster_123",
          email: "mike@bolsterbuilt.com",
        }),
        expires_in: 1,
      });
    }
    if (parsed.href === "https://chatgpt.com/backend-api/codex/responses") {
      assert.equal(init.headers["chatgpt-account-id"], "acct_bolster_123");
      assert.equal(
        init.headers.Authorization,
        "Bearer openai-sub-refreshed-token",
      );
      return new Response(
        'data: {"type":"response.output_text.delta","delta":"ChatGPT subscription works!"}\n\ndata: {"type":"response.completed","response":{"usage":{"input_tokens":20,"output_tokens":8}}}\n\n',
        {
          status: 200,
          headers: { "content-type": "text/event-stream" },
        },
      );
    }

    // 3. Google Gemini subscription OAuth exchange + Code Assist onboarding + streamGenerateContent
    if (parsed.href === "https://oauth2.googleapis.com/token") {
      return Response.json({
        access_token: "google-sub-access-token",
        refresh_token: "google-sub-refresh-token",
        expires_in: 3600,
      });
    }
    if (
      parsed.href ===
      "https://cloudcode-pa.googleapis.com/v1internal:loadCodeAssist"
    ) {
      return Response.json({ cloudaicompanionProject: "bolster-gemini-proj" });
    }
    if (
      parsed.href ===
      "https://cloudcode-pa.googleapis.com/v1internal:streamGenerateContent?alt=sse"
    ) {
      assert.equal(
        init.headers.Authorization,
        "Bearer google-sub-access-token",
      );
      const wrapped = JSON.parse(bodyText);
      assert.equal(wrapped.project, "bolster-gemini-proj");
      return new Response(
        'data: {"response":{"candidates":[{"content":{"parts":[{"text":"Gemini subscription works!"}]}}],"usageMetadata":{"promptTokenCount":10,"candidatesTokenCount":5}}}\n\n',
        {
          status: 200,
          headers: { "content-type": "text/event-stream" },
        },
      );
    }

    throw new Error(`Unhandled remote URL in test: ${parsed.href}`);
  };

  // Non-admins cannot connect company subscriptions.
  const denied = await hq.call("POST", "/ai/oauth/anthropic/start", {
    as: "ben",
  });
  assert.equal(denied.status, 403);

  // Connect Anthropic via PKCE code#state -> saved in central Vault (`vault://accounts/anthropic`).
  const antStart = await hq.call("POST", "/ai/oauth/anthropic/start", {
    as: "ana",
  });
  assert.equal(antStart.status, 200);
  const antState = new URL(antStart.body.authUrl).searchParams.get("state");
  const antDone = await hq.call("POST", "/ai/oauth/anthropic/complete", {
    as: "ana",
    body: {
      flowId: antStart.body.flowId,
      codeOrUrl: `ant_auth_code_123#${antState}`,
    },
  });
  assert.equal(antDone.status, 200);

  // Connect OpenAI via loopback callback URL -> saved in central Vault (`vault://accounts/openai`).
  const oaiStart = await hq.call("POST", "/ai/oauth/openai/start", {
    as: "ana",
  });
  assert.equal(oaiStart.status, 200);
  assert.equal(oaiStart.body.redirectPort, 1455);
  const oaiState = new URL(oaiStart.body.authUrl).searchParams.get("state");
  const oaiDone = await hq.call("POST", "/ai/oauth/openai/complete", {
    as: "ana",
    body: {
      flowId: oaiStart.body.flowId,
      codeOrUrl: `http://localhost:1455/auth/callback?code=oai_code_456&state=${oaiState}`,
    },
  });
  assert.equal(oaiDone.status, 200);

  // Connect Google Gemini via loopback callback URL -> saved in central Vault (`vault://accounts/google`).
  const gemStart = await hq.call("POST", "/ai/oauth/google/start", {
    as: "ana",
    body: { redirectPort: 58123 },
  });
  assert.equal(gemStart.status, 200);
  const gemState = new URL(gemStart.body.authUrl).searchParams.get("state");
  const gemDone = await hq.call("POST", "/ai/oauth/google/complete", {
    as: "ana",
    body: {
      flowId: gemStart.body.flowId,
      codeOrUrl: `http://127.0.0.1:58123/auth/callback?code=gem_code_789&state=${gemState}`,
    },
  });
  assert.equal(gemDone.status, 200);

  // Verify all 3 live in the existing central Vault (`vault_secrets` table under `vault://accounts/<id>`)
  // and appear in `/api/v1/apps` as Vault-backed subscriptions without exposing raw tokens!
  const vaultRows = await hq.db.queryAll("SELECT handle FROM vault_secrets");
  const handles = vaultRows.map((r) => r.handle);
  assert.ok(handles.includes("vault://accounts/anthropic"));
  assert.ok(handles.includes("vault://accounts/openai"));
  assert.ok(handles.includes("vault://accounts/google"));

  const appsList = await hq.call("GET", "/apps", { as: "ben" });
  assert.equal(appsList.status, 200);
  const appConnNames = appsList.body.apps.flatMap((a) =>
    a.connections.map((c) => c.name),
  );
  assert.ok(appConnNames.includes("Anthropic subscription (Vault)"));
  assert.ok(appConnNames.includes("OpenAI subscription (Vault)"));
  assert.ok(appConnNames.includes("Google Gemini subscription (Vault)"));

  // Verify non-admin teammate ("ben") on another device can use all 3 company subscriptions via coding proxy!
  const modelsRes = await hq.call("GET", "/ai/coding/models", { as: "ben" });
  assert.equal(modelsRes.status, 200);
  assert.ok(modelsRes.body.models.includes("claude-opus-4-6"));
  assert.ok(modelsRes.body.models.includes("gpt-5.4"));
  assert.ok(modelsRes.body.models.includes("gemini-2.5-pro"));

  // 1) Anthropic coding proxy call as Ben
  const antProxy = await realFetch(
    `${hq.base}/ai/coding/anthropic/v1/messages`,
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${hq.tokens.ben}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: "claude-sonnet-4-6",
        system: "Help Ben write code.",
        messages: [{ role: "user", content: "Hi" }],
        stream: true,
      }),
    },
  );
  assert.equal(antProxy.status, 200);
  assert.match(await antProxy.text(), /Claude subscription works!/);

  // 2) OpenAI coding proxy call as Ben (triggers automatic Vault refresh because expires_in was 1s!)
  const oaiProxy = await realFetch(
    `${hq.base}/ai/coding/openai/v1/chat/completions`,
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${hq.tokens.ben}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: "gpt-5.4",
        messages: [{ role: "user", content: "Hi" }],
        stream: true,
      }),
    },
  );
  assert.equal(oaiProxy.status, 200);
  const oaiStreamText = await oaiProxy.text();
  assert.match(oaiStreamText, /ChatGPT subscription works!/);
  assert.equal(openaiRefreshed, 1);

  // 3) Google Gemini coding proxy call as Ben (unwraps Code Assist response envelope!)
  const gemProxy = await realFetch(
    `${hq.base}/ai/coding/google/v1beta/models/gemini-2.5-pro:streamGenerateContent`,
    {
      method: "POST",
      headers: {
        "x-goog-api-key": hq.tokens.ben,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        contents: [{ role: "user", parts: [{ text: "Hi" }] }],
      }),
    },
  );
  assert.equal(gemProxy.status, 200);
  const gemStreamText = await gemProxy.text();
  assert.match(gemStreamText, /Gemini subscription works!/);
  assert.doesNotMatch(gemStreamText, /"response":\{"candidates"/);
});

test("exposes GitHub and stored Apps connections to all agents via MCP without exposing secrets", async () => {
  fakeRemote = async (parsed, init) => {
    assert.equal(parsed.hostname, "api.github.com");
    assert.equal(init.headers.Authorization, "Bearer ghp_company_vault_token");
    if (parsed.pathname === "/user") {
      return Response.json({ login: "bolster-bot" });
    }
    if (
      parsed.pathname === "/repos/TryBolster-ai/berd/issues" &&
      init.method === "POST"
    ) {
      const body = JSON.parse(String(init.body));
      return Response.json(
        {
          number: 42,
          title: body.title,
          html_url: "https://github.com/TryBolster-ai/berd/issues/42",
        },
        { status: 201 },
      );
    }
    if (parsed.pathname === "/repos/TryBolster-ai/berd/pulls") {
      return Response.json([{ number: 7, title: "Add built-in Git" }]);
    }
    throw new Error(
      `Unexpected GitHub call: ${init.method} ${parsed.pathname}`,
    );
  };

  // Admin connects GitHub once in Apps (stored in central Vault).
  const created = await hq.call("POST", "/apps/github/connections", {
    as: "ana",
    body: {
      name: "TryBolster-ai",
      config: {},
      secret: "ghp_company_vault_token",
    },
  });
  assert.equal(created.status, 200);

  // Any teammate's agent calls `POST /api/v1/mcp` -> discovers & runs GitHub tools!
  const listRes = await hq.call("POST", "/mcp", {
    as: "ben",
    body: {
      jsonrpc: "2.0",
      id: 1,
      method: "tools/call",
      params: { name: "list_connected_apps", arguments: {} },
    },
  });
  assert.equal(listRes.status, 200);
  const listedPayload = JSON.parse(listRes.body.result.content[0].text);
  assert.equal(listedPayload.connections.length, 1);
  assert.equal(listedPayload.connections[0].connectorId, "github");
  assert.equal(
    JSON.stringify(listedPayload).includes("ghp_company_vault_token"),
    false,
  );

  // Run connector action `create_issue` via MCP
  const issueRes = await hq.call("POST", "/mcp", {
    as: "ben",
    body: {
      jsonrpc: "2.0",
      id: 2,
      method: "tools/call",
      params: {
        name: "run_connected_app_action",
        arguments: {
          connectorId: "github",
          action: "create_issue",
          input: {
            repo: "TryBolster-ai/berd",
            title: "Shipped via MCP",
            body: "Created through central Vault!",
          },
        },
      },
    },
  });
  const issuePayload = JSON.parse(issueRes.body.result.content[0].text);
  assert.equal(issuePayload.result.number, 42);

  // Call `github_connection_api` via MCP
  const pullsRes = await hq.call("POST", "/mcp", {
    as: "ben",
    body: {
      jsonrpc: "2.0",
      id: 3,
      method: "tools/call",
      params: {
        name: "github_connection_api",
        arguments: {
          method: "GET",
          path: "/repos/TryBolster-ai/berd/pulls?state=open",
        },
      },
    },
  });
  const pullsPayload = JSON.parse(pullsRes.body.result.content[0].text);
  assert.equal(pullsPayload.data[0].number, 7);

  // Verify direct PR merge via MCP is blocked so human merge rule holds!
  const mergeAttempt = await hq.call("POST", "/mcp", {
    as: "ben",
    body: {
      jsonrpc: "2.0",
      id: 4,
      method: "tools/call",
      params: {
        name: "github_connection_api",
        arguments: {
          method: "PATCH",
          path: "/repos/TryBolster-ai/berd/pulls/7/merge",
        },
      },
    },
  });
  assert.ok(mergeAttempt.body.error);
  assert.match(mergeAttempt.body.error.message, /cannot merge pull requests/i);
});
