import { ProductError } from "./errors.mjs";
import { readCompetitors } from "./competitors.mjs";
import { nowIso, needed, newId, text } from "./store.mjs";

const PREFIX = "/api/v1/products";
const COUNTED = {
  why: "Nobody can say whether a change helps until this is counted",
  mustStay: ["Everything customers see and can do. They notice nothing"],
};

/** "/:id/keeps/:keepId" against "/p1/keeps/k2". */
function match(pattern, path) {
  const [wanted, given] = [pattern.split("/"), path.split("/")];
  if (wanted.length !== given.length) return null;
  const params = {};
  for (const [i, part] of wanted.entries()) {
    if (part.startsWith(":"))
      params[part.slice(1)] = decodeURIComponent(given[i]);
    else if (part !== given[i]) return null;
  }
  return params;
}

/**
 * What people may ask of products over HTTP. Everybody signed in can look, talk to a
 * product manager, ask for a change and report a bug. Only the person responsible for a
 * product or an admin can approve, confirm, drop and set up, and each route says so
 * itself with `decide` or `admin`.
 */
export function createRoutes(products) {
  const {
    db,
    store,
    spec,
    design,
    work,
    coding,
    merge,
    bugs,
    view,
    routines,
    intake,
    github,
    setup,
    pictureExists,
    wakeTalk,
    appsChanged,
  } = products;

  /** The product, once it is clear that this person may decide about it. */
  const decide = async ({ userId, params }) => {
    const product = await store.get(params.id);
    await store.mustDecide(userId, product);
    return product;
  };
  const admin = ({ userId }) => store.mustBeAdmin(userId);
  const forChange = async ({ userId, params }, { mustDecide }) => {
    const change = await store.change(params.id);
    const product = await store.get(change.productId);
    if (mustDecide) await store.mustDecide(userId, product);
    return { change, product };
  };
  const picture = async (id) => {
    if (id === undefined || id === null || id === "") return null;
    if (!(await pictureExists(id)))
      throw new ProductError("That picture is not there. Add it again");
    return id;
  };

  const routes = [
    ["GET", "", ({ userId }) => view.home(userId)],
    [
      "POST",
      "",
      async (ask) => {
        await admin(ask);
        const product = await store.create({
          name: ask.body.name,
          covers: ask.body.covers,
        });
        await bugs.sortAgain();
        return { product };
      },
    ],
    [
      "POST",
      "/pause",
      async (ask) => {
        await admin(ask);
        await store.pauseAll(Boolean(ask.body.paused));
        store.announce();
      },
    ],
    [
      "GET",
      "/github/:id/repos",
      async ({ userId, params }) => {
        // Names of private repos are not for everybody.
        const all = await store.list();
        const decides = await Promise.all(
          all.map((p) => store.decides(userId, p)),
        );
        if (!decides.includes(true)) await store.mustBeAdmin(userId);
        return { repos: await github.repos(params.id) };
      },
    ],

    [
      "POST",
      "/systems",
      async (ask) => {
        await admin(ask);
        return { system: await design.createSystem(ask.userId, ask.body) };
      },
    ],
    [
      "PATCH",
      "/systems/:id",
      async ({ userId, params, body }) => {
        const users = (await store.list()).filter(
          (p) => p.settings.designSystemId === params.id,
        );
        if (!users.some((p) => p.responsibleId === userId))
          await store.mustBeAdmin(userId);
        await design.updateSystem(params.id, body);
      },
    ],
    [
      "DELETE",
      "/systems/:id",
      async (ask) => {
        await admin(ask);
        await design.removeSystem(ask.params.id);
      },
    ],

    /* Bolster is connected in Apps now. These two are for the app from before that. Apps
       is told, because it shows the same keys, and used to go on showing the old ones. */
    [
      "POST",
      "/keys",
      async (ask) => {
        await admin(ask);
        const { key } = await intake.createKey(ask.userId, ask.body.name);
        appsChanged();
        return { key };
      },
    ],
    [
      "DELETE",
      "/keys/:id",
      async (ask) => {
        await admin(ask);
        await intake.removeKey(ask.params.id);
        appsChanged();
      },
    ],

    [
      "POST",
      "/bugs",
      async ({ userId, body }) => {
        const id = await bugs.add({
          source: "hq",
          externalId: newId("report"),
          fromCustomer: false,
          productId: body.productId || undefined,
          title: body.title,
          body: body.body,
          page: body.page,
          companies: (Array.isArray(body.companies) ? body.companies : [])
            .map((c) => text(c, 100))
            .filter(Boolean)
            .slice(0, 50),
          stopsWork: Boolean(body.stopsWork),
          reportedBy: await store.nameOf(userId),
        });
        return { bug: await bugs.get(id) };
      },
    ],
    ["PATCH", "/bugs/:id", ({ params, body }) => bugs.update(params.id, body)],
    [
      "GET",
      "/bugs/:id/reports",
      async ({ params }) => ({ reports: await bugs.reports(params.id) }),
    ],
    ["POST", "/bugs/:id/separate", ({ params }) => bugs.separate(params.id)],
    [
      "POST",
      "/bugs/:id/plan",
      async ({ userId, params }) => {
        const bug = await bugs.get(params.id);
        if (!bug.productId)
          throw new ProductError("Say which product it belongs to first");
        const product = await store.get(bug.productId);
        if (product.stage !== "on")
          throw new ProductError(
            `${product.name} has no product manager yet. Set one up first`,
            409,
          );
        const change = (await store.changes(product.id)).find(
          (c) => c.bugId === bug.id && c.status !== "dropped",
        );
        if (change) throw new ProductError("There is a plan for it already");
        const made = await work.create(product, {
          kind: "fix",
          status: "planning",
          origin: "bug",
          bugId: bug.id,
          fromCustomer: bug.fromCustomer,
          askedBy: userId,
          title: bug.title,
        });
        products.wake(product.id);
        return { changeId: made.id };
      },
    ],

    [
      "POST",
      "/changes/:id/plan",
      async (ask) => {
        const { change, product } = await forChange(ask, {});
        if (product.stage !== "on")
          throw new ProductError("Finish setting it up first", 409);
        // Anybody may ask for one, because a plan changes nothing. But a deep one costs
        // a lot, and a new one takes away what somebody may be about to approve.
        if (change.deep || change.plan)
          await store.mustDecide(ask.userId, product);
        await work.plan(change, product, ask.userId);
      },
    ],
    [
      "PATCH",
      "/changes/:id",
      async (ask) => {
        const { change } = await forChange(ask, { mustDecide: true });
        if (typeof ask.body?.title === "string") {
          await work.rename(change, ask.body.title);
        }
        if (ask.body?.deep !== undefined || ask.body?.agents !== undefined) {
          await work.choose(change, ask.body);
        }
      },
    ],
    [
      "POST",
      "/changes/:id/build",
      async (ask) => {
        const { change } = await forChange(ask, { mustDecide: true });
        await work.build(change, ask.userId);
      },
    ],
    [
      "POST",
      "/changes/:id/drop",
      async (ask) => {
        const { change } = await forChange(ask, { mustDecide: true });
        await work.drop(change, ask.body.why);
      },
    ],
    [
      "POST",
      "/changes/:id/revise",
      async (ask) => {
        const { change } = await forChange(ask, { mustDecide: true });
        await work.revise(change, ask.body.text);
      },
    ],
    [
      "POST",
      "/changes/:id/stop",
      async (ask) => {
        const { change } = await forChange(ask, { mustDecide: true });
        await work.stop(change, await store.nameOf(ask.userId));
      },
    ],
    [
      "POST",
      "/changes/:id/continue",
      async (ask) => {
        const { change, product } = await forChange(ask, { mustDecide: true });
        await work.goOn(change, product);
      },
    ],
    /* Changing the code on one's own computer. No setup, limit or AI account is asked for,
       see coding.mjs. The id of a person is "local" on a server without sign-in, as for
       messages. */
    [
      "POST",
      "/:id/code",
      async (ask) =>
        coding.begin(await decide(ask), ask.userId || "local", ask.body),
    ],
    [
      "POST",
      "/changes/:id/code",
      async (ask) => {
        const { change, product } = await forChange(ask, { mustDecide: true });
        return coding.take(change, product, ask.userId || "local", ask.body);
      },
    ],
    [
      "POST",
      "/changes/:id/code/step",
      async (ask) => {
        const { change } = await forChange(ask, { mustDecide: true });
        await coding.step(change, ask.userId || "local", ask.body);
      },
    ],
    [
      "GET",
      "/changes/:id/code/archive-source",
      async (ask) => {
        const { change, product } = await forChange(ask, { mustDecide: true });
        return coding.archiveSource(change, product, {
          ref: ask.query?.get?.("ref") || "base",
          have: ask.query?.get?.("have") || "",
        });
      },
    ],
    [
      "GET",
      "/changes/:id/code/archive",
      async (ask) => {
        const { change, product } = await forChange(ask, { mustDecide: true });
        const archive = await coding.archive(change, product, {
          ref: ask.query?.get?.("ref") || "base",
        });
        return {
          __archiveStream: archive.stream,
          headers: {
            "Content-Type": "application/gzip",
            "X-Hq-Sha": archive.sha,
            "X-Hq-Base-Sha": archive.baseSha,
            "X-Hq-Branch-Sha": archive.branchSha,
          },
        };
      },
    ],
    [
      "POST",
      "/changes/:id/sync",
      async (ask) => {
        const { change, product } = await forChange(ask, { mustDecide: true });
        return coding.sync(change, product, ask.userId || "local", ask.body);
      },
    ],
    [
      "POST",
      "/changes/:id/send",
      async (ask) => {
        const { change, product } = await forChange(ask, { mustDecide: true });
        return coding.send(change, product, ask.userId || "local", ask.body);
      },
    ],
    [
      "POST",
      "/changes/:id/ux-review",
      async (ask) => {
        const { change, product } = await forChange(ask, { mustDecide: true });
        const uxReview = await spec.recordUxReview(change, product, ask.body);
        return { uxReview };
      },
    ],
    // The only way in which HQ merges.
    [
      "POST",
      "/changes/:id/merge",
      async (ask) => {
        const { change, product } = await forChange(ask, { mustDecide: true });
        await merge(ask.userId || "local", change, product, ask.body);
      },
    ],
    [
      "POST",
      "/changes/:id/undo",
      async (ask) => {
        const { change, product } = await forChange(ask, { mustDecide: true });
        const undo = await work.undo(change, product, ask.userId);
        return { changeId: undo.id };
      },
    ],
    [
      "POST",
      "/changes/:id/look",
      async (ask) => products.lookAt((await forChange(ask, {})).change.id),
    ],
    [
      "GET",
      "/changes/:id/diff",
      async (ask) => {
        const { change, product } = await forChange(ask, {});
        const repo = product.repos.find((r) => r.repo === change.repo);
        if (!repo || !change.prNumber)
          throw new ProductError("There is no pull request yet", 404);
        const files = await (await github.open(repo)).pullFiles(
          change.prNumber,
        );
        return {
          files: files.map((f) => ({
            path: f.filename,
            patch: f.patch ?? "This file is too large to show here",
          })),
        };
      },
    ],

    ["GET", "/:id", ({ userId, params }) => view.detail(userId, params.id)],
    [
      "GET",
      "/:id/drawings",
      async ({ params }) => ({ drawings: await design.drawings(params.id) }),
    ],
    [
      "GET",
      "/:id/canvas",
      async ({ params, query }) => {
        const product = await store.get(params.id);
        const system = await design.system(product.settings.designSystemId);
        const screens = await design.screens(product.id);
        const mockups = await design.mockups(product.id);
        const seriesFilter = query?.get?.("seriesId") || "";
        const wantHtml =
          Boolean(seriesFilter) || query?.get?.("includeHtml") === "1";
        const drawingsById = wantHtml
          ? new Map((await design.drawings(product.id)).map((d) => [d.id, d]))
          : new Map();
        const filtered = seriesFilter
          ? mockups.filter((m) => m.seriesId === seriesFilter)
          : mockups;
        return {
          product,
          system,
          screens,
          mockups: filtered.map((m) => {
            const drawing = wantHtml ? drawingsById.get(m.id) : null;
            return drawing
              ? {
                  ...m,
                  desktopHtml: drawing.desktopHtml,
                  phoneHtml: drawing.phoneHtml,
                }
              : m;
          }),
        };
      },
    ],
    [
      "POST",
      "/:id/mockups",
      async (ask) => {
        const product = await decide(ask);
        const { body } = ask;
        const existing = await design.screens(product.id);
        const before = body.seriesId
          ? await design.newest(product.id, body.seriesId)
          : null;
        let screenId = before?.screen_id ?? null;
        if (!screenId) {
          const wantedId = String(body.screenId ?? "").trim();
          const wantedName = String(body.screenName ?? "").trim();
          const hit =
            existing.find((s) => s.id === wantedId) ??
            existing.find(
              (s) =>
                s.name.toLowerCase() === (wantedName || wantedId).toLowerCase(),
            );
          screenId = hit
            ? hit.id
            : await design.addScreen(
                product.id,
                needed(
                  wantedName || wantedId || body.title,
                  "A screen name",
                  80,
                ),
              );
        }
        const mockupId = await design.addMockup(product, {
          seriesId: body.seriesId,
          screenId,
          changeId: body.changeId || undefined,
          title: body.title,
          note: body.note,
          desktop: body.desktopHtml ?? body.desktop,
          phone: body.phoneHtml ?? body.phone,
          systemId: body.systemId,
        });
        const row = await design.drawing(mockupId);
        return {
          mockupId,
          seriesId: row?.series_id ?? mockupId,
          version: Number(row?.version ?? 1),
          screenId,
        };
      },
    ],
    [
      "PATCH",
      "/:id",
      async (ask) => {
        await spec.update(await decide(ask), ask.body);
        if (ask.body.words !== undefined || ask.body.name !== undefined)
          await bugs.sortAgain();
      },
    ],
    [
      "DELETE",
      "/:id",
      async (ask) => {
        await admin(ask);
        await spec.remove(await store.get(ask.params.id));
      },
    ],
    [
      "POST",
      "/:id/user-flows",
      async (ask) => {
        const product = await decide(ask);
        const flow = await spec.upsertUserFlow(
          product,
          ask.userId || "local",
          ask.body,
        );
        return { flow };
      },
    ],
    [
      "PATCH",
      "/:id/user-flows/:flowId",
      async (ask) => {
        const product = await decide(ask);
        const flow = await spec.upsertUserFlow(product, ask.userId || "local", {
          ...ask.body,
          id: ask.params.flowId,
        });
        return { flow };
      },
    ],
    [
      "DELETE",
      "/:id/user-flows/:flowId",
      async (ask) => {
        await spec.removeUserFlow(await decide(ask), ask.params.flowId);
        return { ok: true };
      },
    ],
    [
      "POST",
      "/:id/repos",
      async (ask) => {
        await spec.addRepo(await decide(ask), ask.body);
        await bugs.sortAgain();
      },
    ],
    [
      "PATCH",
      "/:id/repos/:repoId",
      async (ask) =>
        spec.updateRepo(await decide(ask), ask.params.repoId, ask.body),
    ],
    [
      "DELETE",
      "/:id/repos/:repoId",
      async (ask) => spec.removeRepo(await decide(ask), ask.params.repoId),
    ],
    [
      "POST",
      "/:id/release-targets",
      async (ask) => spec.createReleaseTarget(await decide(ask), ask.body),
    ],
    [
      "DELETE",
      "/:id/release-targets/:targetId",
      async (ask) =>
        spec.removeReleaseTarget(await decide(ask), ask.params.targetId),
    ],

    [
      "POST",
      "/:id/setup/start",
      async (ask) => setup.start(await decide(ask), ask.userId, ask.body),
    ],
    [
      "POST",
      "/:id/setup/north-star",
      async (ask) => {
        const product = await decide(ask);
        if (ask.body.name)
          await spec.setNorthStar(product, ask.body, ask.userId);
        else await setup.pickNorthStar(product);
      },
    ],
    [
      "POST",
      "/:id/setup/count",
      async (ask) => {
        const product = await decide(ask);
        const star = product.spec.northStar;
        if (!star) throw new ProductError("Pick its north star first", 409);
        if (ask.body.alreadyCounted) {
          await setup.startsCounting(product.id, star.name);
          return;
        }
        await work.mayBuild(product, { kind: "count" });
        const { count } = await view.setupOf(product.id);
        if (count !== "todo")
          throw new ProductError("That change is on its way already", 409);
        await work.create(product, {
          kind: "count",
          status: "queued",
          origin: "person",
          askedBy: ask.userId,
          approvedBy: ask.userId,
          title: `Count who uses ${product.name}`,
          repo: product.repos.find((r) => r.access === "change").repo,
          plan: {
            ...COUNTED,
            counts: star.name,
            what: `Bolster starts to record, for ${product.name}: who uses it and how often, and "${star.name}" as started, finished and failed. ${star.why}`,
            workedIf: "The Health tab shows numbers after the next release",
          },
          task: `This change only adds counting. Find how Bolster records usage today and use exactly that way, its names and its place on the server. Add what is missing: one event when somebody uses this product, and events for the north star started, finished and failed, each with the person, the company and the time. Count "finished" where the server has saved the result, never when a screen opens. Do not send names, addresses or prices along. If all of it is counted already, stop and say where.`,
        });
        products.wake(product.id);
      },
    ],
    [
      "POST",
      "/:id/setup/baseline",
      async (ask) => setup.writeBaseline(await decide(ask)),
    ],
    [
      "POST",
      "/:id/setup/finish",
      async (ask) => setup.finish(await decide(ask)),
    ],

    [
      "PATCH",
      "/:id/spec",
      async (ask) => spec.updateSpec(await decide(ask), ask.userId, ask.body),
    ],
    [
      "POST",
      "/:id/keeps",
      async ({ userId, params, body }) => {
        const product = await store.get(params.id);
        // Anybody may suggest one. It counts once somebody who decides confirmed it.
        const own = await store.decides(userId, product);
        await store.addKeep(product.id, body, own ? userId : null);
        store.announce(product.id);
      },
    ],
    [
      "PATCH",
      "/:id/keeps/:keepId",
      async (ask) =>
        spec.updateKeep(await decide(ask), ask.params.keepId, ask.body),
    ],
    [
      "POST",
      "/:id/keeps/:keepId/confirm",
      async (ask) =>
        spec.confirmKeep(await decide(ask), ask.params.keepId, ask.userId),
    ],
    [
      "POST",
      "/:id/keeps/:keepId/drop",
      async (ask) =>
        spec.dropKeep(
          await decide(ask),
          ask.params.keepId,
          ask.userId,
          ask.body.why,
        ),
    ],
    [
      "DELETE",
      "/:id/keeps/:keepId",
      async (ask) => spec.removeKeep(await decide(ask), ask.params.keepId),
    ],

    [
      "POST",
      "/:id/messages",
      async ({ userId, params, body }) => {
        const product = await store.get(params.id);
        // A drawing on the canvas and a picture that shows what is meant.
        const pictures = [];
        for (const id of (Array.isArray(body.pictureIds)
          ? body.pictureIds
          : []
        ).slice(0, 2))
          pictures.push(await picture(id));
        const words = text(body.text, 8_000);
        if (!words && !pictures.length)
          throw new ProductError("Write something first");
        const marks = (Array.isArray(body.marks) ? body.marks : [])
          .map((m) => text(m, 500))
          .filter(Boolean)
          .slice(0, 40);
        await db.exec(
          `INSERT INTO pm_messages
           (id, product_id, author_id, text, pictures_json, marks_json, about_json, failed, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?)`,
          [
            newId("message"),
            product.id,
            userId || "local",
            words,
            JSON.stringify(pictures.filter(Boolean)),
            JSON.stringify(marks),
            JSON.stringify({
              screenId: text(body.screenId, 80) || undefined,
              seriesId: text(body.seriesId, 80) || undefined,
              changeId: text(body.changeId, 80) || undefined,
            }),
            nowIso(),
          ],
        );
        store.announce(product.id);
        wakeTalk(product.id);
      },
    ],

    [
      "POST",
      "/:id/lessons",
      async ({ userId, params, body }) => {
        const product = await store.get(params.id);
        await store.addLesson(
          product.id,
          body.text,
          await store.nameOf(userId),
        );
        store.announce(product.id);
      },
    ],
    [
      "DELETE",
      "/:id/lessons/:lessonId",
      async (ask) => {
        const product = await decide(ask);
        await db.exec(
          "DELETE FROM pm_lessons WHERE id = ? AND product_id = ?",
          [ask.params.lessonId, product.id],
        );
        store.announce(product.id);
      },
    ],

    [
      "PATCH",
      "/:id/routines/:kind",
      async (ask) =>
        spec.updateRoutine((await decide(ask)).id, ask.params.kind, ask.body),
    ],
    [
      "POST",
      "/:id/routines/:kind/run",
      async (ask) => routines.runNow(await decide(ask), ask.params.kind),
    ],

    [
      "POST",
      "/:id/screens",
      async ({ params, body }) => ({
        screenId: await design.addScreen(
          (await store.get(params.id)).id,
          needed(body.name, "A name", 80),
        ),
      }),
    ],
    [
      "PATCH",
      "/:id/screens/:screenId",
      async ({ params, body }) => {
        await picture(body.desktopPicture);
        await picture(body.phonePicture);
        await design.updateScreen(params.id, params.screenId, body);
      },
    ],
    [
      "DELETE",
      "/:id/screens/:screenId",
      async (ask) =>
        design.removeScreen((await decide(ask)).id, ask.params.screenId),
    ],
    [
      "PATCH",
      "/:id/mockups/:seriesId",
      async (ask) => {
        // Turned down, it is no longer built. Anybody may see it in another look.
        if (ask.body.turnedDown !== undefined) await decide(ask);
        await design.updateMockup(ask.params.id, ask.params.seriesId, ask.body);
      },
    ],

    [
      "PUT",
      "/:id/competitors",
      async (ask) => {
        const product = await decide(ask);
        const clean = readCompetitors(ask.body);
        await store.updateJson(product.id, "competitors_json", (now) => {
          if ((ask.body.readAt ?? null) !== now.readAt)
            throw new ProductError(
              "It was read again meanwhile. Close this, and change the new answers",
              409,
            );
          return { ...clean, readAt: now.readAt };
        });
      },
    ],
  ];

  /** Returns null when the path is not one of these. */
  return async ({ req, pathname, query, userId, readBody }) => {
    if (pathname !== PREFIX && !pathname.startsWith(`${PREFIX}/`)) return null;
    const path = pathname.slice(PREFIX.length);
    for (const [method, pattern, answer] of routes) {
      const params = method === req.method && match(pattern, path);
      if (!params) continue;
      const body = method === "GET" ? {} : ((await readBody()) ?? {});
      try {
        return {
          status: 200,
          body: (await answer({ userId, params, body, query })) ?? { ok: true },
        };
      } catch (err) {
        // The rest is the server's to answer. It passes on the words alone.
        if (!(err instanceof ProductError) || !err.code) throw err;
        return {
          status: err.statusCode,
          body: { error: err.message, code: err.code },
        };
      }
    }
    return { status: 404, body: { error: "Not found" } };
  };
}
