import { lookHelp, work as runAgent } from "./agent.mjs";
import { blockText, inChat, quoted, readBlocks, sentence } from "./blocks.mjs";
import { openCode } from "./code.mjs";
import {
  RULES,
  describeProduct,
  describeSystem,
  outside,
  planWords,
  titleOf,
} from "./describe.mjs";
import { cleanDrawing } from "./design.mjs";
import { ProductError } from "./errors.mjs";
import { COMPARE_INTRO, OTHERS_HELP, planDeep } from "./planning.mjs";
import { newId, nowIso, text } from "./store.mjs";

const HISTORY = 16;
const MOST_REPOS = 4;
const MOST_SCREENS = 12;
const MOST_DRAWN = 4;
const MOST_MOCKUPS = 4;
const MOST_KEEPS = 40;

const PLAN_HELP = `<plan title="what changes, as a customer would say it" kind="change or fix" repo="owner/name when there are several" bug="id of the bug it fixes, if any">
<why>who has the problem and what it costs them</why>
<what>what changes on the screen, in plain words</what>
<stay>
one thing that must not change on each line, must-keeps first
</stay>
<worked>one number or thing to look at, and when</worked>
</plan>`;
const MOCKUP_HELP = `<mockup screen="id of the screen, or the name of a new one" series="id of the mock-up to redraw, if any" title="short name">
<note>what is new in it</note>
<desktop>HTML for a page 1280px wide</desktop>
<phone>HTML for a page 390px wide</phone>
</mockup>
A mock-up is plain HTML with inline styles or one <style>, no scripts, no links to files, and SVG for pictures. Use the design system's variables for every colour, size and corner. Always draw desktop and phone. Draw the whole screen with believable made-up content, not only the new part.`;

const CHAT_RULES = `# Your answer
Look at the code first when the question is about how something works or what would have to change. Then answer with:
<reply>What you say to them. Short, plain words, Markdown allowed. Answer the question first.</reply>
Add these after the reply, only when they help:
- A plan, when they ask for a change and you know enough. It is shown under your reply with a Build it button, so do not repeat it. When something important is unclear, ask one question in the reply and make no plan. One plan at most.
${PLAN_HELP}
- A mock-up, when a screen changes or they ask to see or redraw one.
${MOCKUP_HELP}
- <lesson>one short sentence</lesson> when they tell you something to do differently from now on.
- <keep place="where" why="why it matters">what customers can do</keep> to suggest a must-keep. A person confirms it.
When a change is large or could break a lot, say in the reply that whoever decides about this product can press Options under its plan and pick Deep. Several agents then plan and check it, which costs more.`;

const planRules = (intro, more = "") => `# Your answer
${intro} Answer with a plan, and with a mock-up when a screen changes in a way worth seeing first:
<reply>One or two sentences to go with the plan</reply>
${PLAN_HELP}
${more}${MOCKUP_HELP}
If it cannot be done well, or is there already, answer with <cannot>why, in plain words</cannot>.`;

/* Every tag an answer can be made of. All are looked for at once, because a tag inside
   another one is only text: a reply that repeats a customer's "<lesson>…</lesson>" must
   not teach the product manager anything. */
const PARTS = [
  "reply",
  "cannot",
  "notes",
  "plan",
  "other",
  "mockup",
  "lesson",
  "keep",
  "suggestion",
  "none",
  "northstar",
  "turneddown",
  "purpose",
  "screen",
];
const partsOf = (answer, tag) =>
  readBlocks(answer, PARTS).filter((b) => b.tag === tag);
const partText = (answer, tag) => partsOf(answer, tag)[0]?.body.trim() ?? "";

const linesOf = (value) =>
  value
    .split("\n")
    .map((line) => line.replace(/^[\s*-]+/, "").trim())
    .filter(Boolean);

/** The product manager itself: what it thinks about, and what it then says. */
export function createManager({
  db,
  store,
  design,
  work,
  github,
  asker,
  getPicture,
}) {
  async function say(productId, words, { changeId, mockupId, failed } = {}) {
    await db.exec(
      `INSERT INTO pm_messages
       (id, product_id, text, change_id, mockup_id, pictures_json, marks_json, about_json, failed, created_at)
       VALUES (?, ?, ?, ?, ?, '[]', '[]', '{}', ?, ?)`,
      [
        newId("message"),
        productId,
        text(words, 20_000),
        changeId ?? null,
        mockupId ?? null,
        failed ? 1 : 0,
        nowIso(),
      ],
    );
    store.announce(productId);
  }

  const facts = async (product, strangers) =>
    describeProduct({
      product,
      strangers,
      keeps: await store.keeps(product.id),
      bugs: await store.bugs(product.id),
      changes: await store.changes(product.id),
      usage: await store.usage(product.id),
      lessons: await store.lessons(product.id),
      screens: await design.screens(product.id),
    });

  /** Every repo of a product, at the newest commit its pull requests start from. */
  async function openAll(product) {
    const code = [];
    for (const repo of product.repos.slice(0, MOST_REPOS)) {
      const client = await github.open(repo);
      const sha = await client.head(repo.baseBranch);
      if (!sha)
        throw new ProductError(`${repo.repo} has no branch ${repo.baseBranch}`);
      code.push(await openCode({ github: client, sha, folders: repo.folders }));
    }
    return code;
  }

  /** Thinks with everything about the product and its code at hand. */
  async function think(
    product,
    { rules, task, finish, images, turns, change, strangers, onLook },
  ) {
    const code = await openAll(product);
    return runAgent({
      ask: (request) =>
        asker.ask(
          product.id,
          { ...request, effort: "high", maxTokens: 32_000 },
          change,
        ),
      system: [RULES, rules].join("\n\n"),
      parts: [
        await facts(product, strangers),
        describeSystem(await design.system(product.settings.designSystemId)),
        code.length
          ? lookHelp(code)
          : "No repo is tied to this product yet, so you cannot look at its code. Say so when it matters.",
        ...task,
      ],
      images,
      code,
      mostTurns: turns ?? 16,
      onLook,
      finish: (answer, about) => {
        if (about.cutOff && partsOf(answer, "mockup").some((b) => b.open))
          throw new ProductError(
            "The mock-up was cut off. Draw it again with less in it",
          );
        return finish(answer, about);
      },
    });
  }

  function readPlan(product, answer) {
    const [block] = partsOf(answer, "plan");
    if (!block) return null;
    if (block.open) throw new ProductError("The plan was cut off");
    const part = (tag) => blockText(block.body, tag);
    const plan = {
      why: part("why"),
      what: part("what"),
      mustStay: linesOf(part("stay")).slice(0, 12),
      workedIf: part("worked"),
    };
    if (!block.attrs.title || !plan.why || !plan.what)
      throw new ProductError("A plan needs a title, <why> and <what>");
    const open = product.repos.filter((r) => r.access === "change");
    const repo = block.attrs.repo
      ? open.find((r) => r.repo === block.attrs.repo)
      : open[0];
    if (!repo && open.length)
      throw new ProductError(
        `You may only change ${open.map((r) => r.repo).join(", ")}`,
      );
    return {
      title: block.attrs.title.slice(0, 160),
      kind: block.attrs.kind === "fix" ? "fix" : "change",
      bugId: block.attrs.bug || null,
      repo: repo?.repo ?? null,
      plan,
    };
  }

  /** The mock-ups in an answer. One that cannot be shown goes back to the agent. */
  const readMockups = (answer) =>
    partsOf(answer, "mockup")
      .slice(0, MOST_MOCKUPS)
      .map(({ attrs, body }) => ({
        screen: attrs.screen,
        seriesId: attrs.series,
        title: attrs.title,
        note: blockText(body, "note"),
        ...cleanDrawing({
          desktop: blockText(body, "desktop"),
          phone: blockText(body, "phone"),
        }),
      }));

  /** Puts mock-ups on the canvas. One for a screen that is not there makes it. */
  async function draw(product, mockups, more = {}) {
    let last = null;
    for (const mockup of mockups) {
      const screens = await design.screens(product.id);
      const redrawn = mockup.seriesId
        ? await design.newest(product.id, mockup.seriesId)
        : null;
      // The drawing of what exists today stays. A change to it is a mock-up beside it.
      const series = redrawn?.is_baseline ? null : redrawn;
      const known = screens.find(
        (s) =>
          s.id === mockup.screen ||
          s.name.toLowerCase() === mockup.screen?.toLowerCase(),
      );
      last = await design.addMockup(product, {
        ...mockup,
        ...more,
        seriesId: series?.series_id,
        screenId:
          redrawn?.screen_id ??
          known?.id ??
          (await design.addScreen(
            product.id,
            mockup.screen || mockup.title || "New screen",
          )),
      });
    }
    return last;
  }

  /** A mock-up with its drawing, for an agent that may draw it again. */
  const drawingWords = (m) =>
    `the mock-up "${m.title}" (series ${m.series_id}, version ${m.version}). To change it, draw a <mockup series="${m.series_id}">.\nDesktop:\n${m.desktop_html}\nPhone:\n${m.phone_html}`;

  /** What a message is about, so that nobody has to describe it. */
  async function aboutWords(product, about) {
    const words = [];
    if (about.seriesId) {
      const m = await design.newest(product.id, about.seriesId);
      if (m) words.push(`This is about ${drawingWords(m)}`);
    } else if (about.screenId) {
      const screen = (await design.screens(product.id)).find(
        (s) => s.id === about.screenId,
      );
      if (screen)
        words.push(`This is about the screen "${screen.name}" (${screen.id}).`);
    }
    if (about.changeId) {
      const change = await store.change(about.changeId).catch(() => null);
      if (change?.productId === product.id)
        words.push(
          `This is about the change ${titleOf(change)} (${change.status}).${change.plan ? ` What: ${change.plan.what}` : ""}`,
        );
    }
    return words;
  }

  /** What was drawn for the plan a change has, for whoever writes a new one. Each
      mock-up once, as it was drawn last. */
  function drawnWords(drawn) {
    const last = [...new Map(drawn.map((m) => [m.series_id, m])).values()];
    return last.length
      ? [
          ...last.map(
            (m) => `Drawn for the plan from before: ${drawingWords(m)}`,
          ),
          "What was drawn for that plan goes away with it. Draw again what still fits yours, changed or not.",
        ]
      : [];
  }

  return {
    say,

    /** Answers one message of a person. */
    async answer(message) {
      const product = await store.get(message.productId);
      const earlier = (
        await db.queryAll(
          "SELECT * FROM pm_messages WHERE product_id = ? AND created_at < ? AND failed = 0 ORDER BY created_at DESC LIMIT ?",
          [product.id, message.createdAt, HISTORY],
        )
      ).reverse();
      const name = await store.nameOf(message.authorId);
      const pictures = (
        await Promise.all(message.pictureIds.map(getPicture))
      ).filter(Boolean);
      const bugs = await store.bugs(product.id);
      const result = await think(product, {
        rules: CHAT_RULES,
        images: pictures,
        task: [
          earlier.length
            ? `# The conversation so far\n${earlier.map((m) => `${m.author_id ? "Person" : "You"}: ${quoted(m.text.slice(0, 3_000))}`).join("\n\n")}`
            : "",
          [
            `# ${name} says now`,
            message.text || "(nothing but the picture)",
            message.marks.length &&
              `The first picture is the design canvas with their drawing on it. What they marked:\n${message.marks.map((m) => `- ${m}`).join("\n")}`,
            pictures.length > (message.marks.length ? 1 : 0) &&
              "They added a picture.",
            ...(await aboutWords(product, message.about)),
          ]
            .filter(Boolean)
            .join("\n\n"),
        ].filter(Boolean),
        finish: (answer) => {
          const [reply] = partsOf(answer, "reply");
          if (!reply?.body.trim() || reply.open) return null;
          return {
            reply: reply.body.trim(),
            plan: readPlan(product, answer),
            mockups: readMockups(answer),
            lessons: partsOf(answer, "lesson").map((b) => b.body.trim()),
            keeps: partsOf(answer, "keep"),
          };
        },
      });

      let change = null;
      if (result.plan) {
        const { bugId, ...plan } = result.plan;
        const bug = bugs.find((b) => b.id === bugId);
        change = await work.create(product, {
          ...plan,
          status: "plan",
          origin: bug ? "bug" : "person",
          bugId: bug?.id,
          // Its words came from outside, so a person presses Build it.
          fromCustomer: bug?.fromCustomer,
          askedBy: message.authorId,
        });
      }
      const mockupId = await draw(product, result.mockups, {
        changeId: change?.id,
      });
      for (const lesson of result.lessons.filter(Boolean).slice(0, 3))
        await store.addLesson(product.id, lesson, `${name} in chat`);
      for (const keep of result.keeps.slice(0, 5))
        await store.addKeep(
          product.id,
          { text: keep.body, place: keep.attrs.place, why: keep.attrs.why },
          null,
        );
      await say(product.id, result.reply, { changeId: change?.id, mockupId });
    },

    /** Writes the plan for a suggestion or a bug, or a new one for a change that has
        one. */
    async plan(change) {
      const product = await store.get(change.productId);
      const bug = change.bugId
        ? (await store.bugs(product.id)).find((b) => b.id === change.bugId)
        : null;
      const task = [
        bug
          ? `# Plan a fix for this bug\nIt was reported ${bug.reportedAt.slice(0, 10)}. ${bug.stopsWork ? "It stops people working." : ""}\n${outside(`${bug.title}\n${bug.page ? `On ${bug.page}\n` : ""}${bug.body}`)}\nFind out in the code why it happens. Say so when you cannot find it.`
          : `# Plan this\n${change.title}\nProblem: ${change.problem}\nSolution: ${change.solution}\nProof: ${change.proof}`,
        change.plan &&
          `A person read this plan and wants a better one. Keep what is good in it.\n${planWords(change)}`,
      ].filter(Boolean);
      const write = ({ rules, about = [], read = () => ({}), ...more }) =>
        think(product, {
          change,
          strangers: change.fromCustomer || product.settings.build !== "auto",
          rules,
          task: [...task, ...about],
          finish: (answer) => {
            const cannot = partText(answer, "cannot");
            const plan = cannot ? { cannot } : readPlan(product, answer);
            return plan && { ...plan, ...read(answer) };
          },
          ...more,
        });
      const forPeople = (answer) => ({
        reply: partText(answer, "reply"),
        mockups: readMockups(answer),
      });
      const step = (words) => work.step(change, words);
      const before = await design.drawnFor(change.id);
      const drawn = drawnWords(before);
      const writing = () => step("One agent writes the plan");
      const result = change.deep
        ? await planDeep({
            planHelp: PLAN_HELP,
            step,
            suggest: (rules, onLook) =>
              write({
                rules,
                turns: 24,
                onLook,
                read: (answer) => ({ notes: partText(answer, "notes") }),
              }),
            decide: (plans, onLook) =>
              write({
                rules: planRules(COMPARE_INTRO, OTHERS_HELP),
                about: [...plans, ...drawn],
                onLook,
                read: (answer) => ({
                  ...forPeople(answer),
                  others: partsOf(answer, "other")
                    .map((b) => b.body.trim().slice(0, 400))
                    .filter(Boolean)
                    .slice(0, 2),
                }),
              }),
          })
        : await writing().then(() =>
            write({
              rules: planRules(
                "Read the code until you know what is there now and what has to change.",
              ),
              about: drawn,
              onLook: writing,
              read: forPeople,
            }),
          );
      const now = await work.mine(change);
      if (!now) return null;
      if (result.cannot && now.plan) {
        // Somebody may still want it as it was planned before.
        await work.move(now, "plan", { steps_json: "[]" });
        await say(
          product.id,
          `I found no better plan for "${inChat(change.title)}". ${sentence(result.cannot)} The plan from before is still there.`,
          { changeId: change.id },
        );
        return null;
      }
      if (result.cannot) {
        await work.move(now, "dropped", { note: result.cannot.slice(0, 500) });
        await say(
          product.id,
          `I will not do "${inChat(change.title)}". ${result.cannot}`,
        );
        return null;
      }
      const planned = await work.move(now, "plan", {
        title: result.title,
        repo: result.repo,
        plan_json: JSON.stringify({
          ...result.plan,
          deep: change.deep,
          others: result.others ?? [],
          // An answer in the chat from before this showed another plan.
          writtenAt: nowIso(),
        }),
        steps_json: "[]",
      });
      // They are pictures of the plan from before, and whoever builds this one would be
      // told to make it look like them. Only what this agent was shown: what a person had
      // drawn while it was writing stays, because they asked for it last. This agent's own
      // would lie on top of that and be built instead, so it is left out then.
      await design.putAside(before);
      const redrawn = (await design.drawnFor(change.id)).length > 0;
      const mockupId = redrawn
        ? null
        : await draw(product, result.mockups, { changeId: change.id });
      const reply = result.reply || "Here is a plan.";
      await say(
        product.id,
        redrawn && result.mockups.length
          ? `${sentence(reply)} The mock-up was redrawn while I wrote this, so I kept that one and not mine.`
          : reply,
        { changeId: change.id, mockupId },
      );
      return planned;
    },

    /** Up to three ideas, each with its proof. Fewer is fine, and none is an answer. */
    async suggest(productId) {
      const product = await store.get(productId);
      // An idea may be built without asking then, so it comes from HQ's own facts alone.
      const strangers = product.settings.build !== "auto";
      const { ideas, none } = await think(product, {
        strangers,
        rules: `# Your answer
Look for what would help customers of this product most: where usage drops or things fail, bugs of the same kind, what competitors have and it lacks, what is hard to find on the screen. Do not repeat a change or suggestion that is on the list already, or one that was dropped.
Answer with up to three, the best first:
<suggestion title="what to do, in a few words">
<problem>who has it and what it costs them</problem>
<solution>what would change, in one or two sentences</solution>
<proof>the number, bug or line of code that shows it. Say when it is only your judgement</proof>
</suggestion>
or <none>why there is nothing worth doing now</none>`,
        task: [
          `# What competitors have\n${competitorWords(product.competitors)}`,
          "# Bring your suggestions for this week",
        ],
        finish: (answer) => {
          const ideas = partsOf(answer, "suggestion").slice(0, 3);
          const none = partText(answer, "none");
          return ideas.length || none ? { ideas, none } : null;
        },
      });
      for (const { attrs, body } of ideas)
        await work.create(product, {
          status: "suggested",
          origin: "idea",
          // It read customers' words, and one may have written it into the idea.
          fromCustomer: strangers,
          title: attrs.title,
          problem: blockText(body, "problem"),
          solution: blockText(body, "solution"),
          proof: blockText(body, "proof"),
        });
      return ideas.length
        ? `${ideas.length} new ${ideas.length === 1 ? "suggestion" : "suggestions"}, on the Work tab: ${ideas.map((i) => inChat(i.attrs.title ?? "")).join("; ")}`
        : `No suggestions this week. ${none}`;
    },

    /** Reads the code and picks the number that says customers get value. */
    async pickNorthStar(productId) {
      const product = await store.get(productId);
      return think(product, {
        rules: `# Your answer
Pick the north star of this product: the one number that says customers got value from it. It counts one job that people come to this product to get done, as started, finished and failed. Opening a screen is not value. It must be something Bolster can know from its own records.
Read the code to see what people do in this product and what is counted already. Then answer with:
<northstar name="jobs put on real dates"><why>one or two plain sentences: what it says, and where Bolster knows it from</why></northstar>
<turneddown name="another number">why it is not the one, in one sentence</turneddown>
with two or three that you turned down.`,
        task: ["# Pick the north star"],
        finish: (answer) => {
          const [star] = partsOf(answer, "northstar");
          if (!star?.attrs.name) return null;
          return {
            name: star.attrs.name.slice(0, 120),
            why: blockText(star.body, "why") || star.body.trim(),
            turnedDown: partsOf(answer, "turneddown")
              .slice(0, 4)
              .map((b) => ({ name: b.attrs.name ?? "", why: b.body.trim() })),
          };
        },
      });
    },

    /** Writes down what exists today: what it is for, its must-keeps and its screens. */
    async writeBaseline(productId, onStep) {
      const product = await store.get(productId);
      const found = await think(product, {
        turns: 24,
        rules: `# Your answer
Write down this product as it is today, from the code, its tests and its docs. A person confirms each line, so write only what you saw in the code, and leave out what is unfinished or switched off. Answer with:
<purpose>What this product is for, in one or two plain sentences</purpose>
<keep place="the screen and the button" why="who relies on it and for what">What a customer can do, such as: A contractor can download the estimate as Excel</keep>
<screen name="Schedule board">the file that shows it</screen>
with 10 to 30 <keep> lines, the most important first, and every main screen, the most used first.`,
        task: ["# Write down what exists today"],
        finish: (answer) => {
          const keeps = partsOf(answer, "keep").filter((b) => !b.open);
          const purpose = partText(answer, "purpose");
          if (!purpose || !keeps.length) return null;
          return {
            purpose,
            keeps: keeps.slice(0, MOST_KEEPS),
            screens: partsOf(answer, "screen").slice(0, MOST_SCREENS),
          };
        },
      });

      const known = new Set(
        (await store.keeps(productId)).map((k) => k.text.toLowerCase()),
      );
      for (const { attrs, body } of found.keeps)
        if (!known.has(body.trim().toLowerCase()))
          await store.addKeep(
            productId,
            { text: body, place: attrs.place, why: attrs.why },
            null,
          );
      await store.updateJson(productId, "spec_json", (spec) => ({
        ...spec,
        purpose: spec.purpose || found.purpose,
        updatedAt: nowIso(),
      }));
      const names = new Set(
        (await design.screens(productId)).map((s) => s.name.toLowerCase()),
      );
      const fresh = found.screens.filter(
        (s) => s.attrs.name && !names.has(s.attrs.name.toLowerCase()),
      );
      for (const { attrs } of fresh)
        await design.addScreen(productId, attrs.name);

      // The spec is what the setup waits for. A drawing that fails is left out, and a
      // person can add a picture instead.
      for (const { attrs, body } of fresh.slice(0, MOST_DRAWN)) {
        await onStep(`Drawing ${attrs.name}`);
        await drawAsItIs(product, attrs.name, body).catch((err) =>
          console.error("[products]", err.message),
        );
      }
    },
  };

  async function drawAsItIs(product, name, file) {
    const mockups = await think(product, {
      rules: `# Your answer
Draw one screen exactly as the code has it today, with nothing better or new in it. Read the files that show it first. Answer with:
${MOCKUP_HELP}`,
      task: [`# Draw the screen "${name}" as it is\nStart at: ${file}`],
      finish: (answer) => {
        const drawn = readMockups(answer);
        return drawn.length ? drawn : null;
      },
    });
    await draw(product, [{ ...mockups[0], screen: name, seriesId: "" }], {
      isBaseline: true,
    });
  }
}

const competitorWords = ({ names, rows }) =>
  rows.length
    ? rows
        .map(
          (row) =>
            `- ${row.name}: ours ${row.ours.answer}, ${names.map((n) => `${n} ${row.theirs[n]?.answer ?? "not_sure"}`).join(", ")}`,
        )
        .join("\n")
    : "Nobody compared yet.";
