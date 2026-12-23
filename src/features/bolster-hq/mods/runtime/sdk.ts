import { useOpenFile } from "../../files/screen/useOpenFile";
import { fileActions, useFiles } from "../../files/useFiles";
import {
  canUserSeeAgent,
  canUserSeeChannel,
  useBolsterHqStore,
} from "../../store/useBolsterHqStore";
import { useWorkflows, workflowApi } from "../../workflows/useWorkflows";
import type { TaskStatus } from "../../types";
import type { ModProps, RunningMod } from "../types";
import { modServer } from "../useMods";
import {
  fileFor,
  listFiles,
  mayHearOf,
  pathOf,
  readFile,
  seesOpenFiles,
} from "./modFiles";

type Args = Record<string, unknown>;

const text = (value: unknown) =>
  value === undefined || value === null ? "" : String(value);

/* A published mod runs as whoever opens HQ, and can store what it reads for
   everyone. So it sees private channels only when the person looking wrote it
   themselves: otherwise one person's mod could copy out another's private
   conversations. */
function visibleChannels(mod: RunningMod) {
  const s = useBolsterHqStore.getState();
  return s.channels.filter(
    (c) =>
      canUserSeeChannel(c, s.currentUserId) && (!c.private || mod.isAuthor),
  );
}

function requireChannel(mod: RunningMod, id: unknown): string {
  const channel = visibleChannels(mod).find((c) => c.id === id);
  if (!channel) throw new Error("That channel is not available to this mod");
  return channel.id;
}

const visibleLists = (mod: RunningMod) => {
  const channels = new Set(visibleChannels(mod).map((c) => c.id));
  return useWorkflows.getState().lists.filter((l) => channels.has(l.channelId));
};

/** Whether a mod may be told about the channel or file that `props` names. What it
    is told and where it draws follow the same rule as what it reads. */
export const maySee = (mod: RunningMod, { channelId, filePath }: ModProps) =>
  (!channelId || visibleChannels(mod).some((c) => c.id === channelId)) &&
  (!filePath || mayHearOf(mod, filePath));

/** Whether a mod may see what is on screen now. */
export const seesScreen = (mod: RunningMod) => {
  const { view, activeChannelId } = useBolsterHqStore.getState();
  if (view === "dm") return mod.isAuthor;
  return (
    maySee(mod, {
      channelId: view === "channel" ? activeChannelId : undefined,
    }) && seesOpenFiles(mod)
  );
};

const requireTask = (mod: RunningMod, id: unknown) => {
  const seen = reads.tasks(mod, {}) as { id: string }[];
  if (!seen.some((t) => t.id === id))
    throw new Error("That task is not available to this mod");
  return text(id);
};
const requirePerson = (id: unknown) => {
  if (!useBolsterHqStore.getState().people.some((p) => p.id === id))
    throw new Error("There is no such person");
  return text(id);
};
const STATUSES: TaskStatus[] = ["todo", "in_progress", "review", "done"];
const requireStatus = (value: unknown) => {
  const status = STATUSES.find((s) => s === value);
  if (!status) throw new Error(`A status is one of: ${STATUSES.join(", ")}`);
  return status;
};

/** Everything `hq.read` and `hq.watch` can return, some of it only after asking the
    server. Names match the catalog. */
export const reads: Record<string, (mod: RunningMod, query: Args) => unknown> =
  {
    me: () => {
      const s = useBolsterHqStore.getState();
      const me = s.people.find((p) => p.id === s.currentUserId);
      return me ? { id: me.id, name: me.name, role: me.role } : null;
    },
    people: () =>
      useBolsterHqStore
        .getState()
        .people.map(({ id, name, handle, role, online, activity }) => ({
          id,
          name,
          handle,
          role,
          online,
          activity,
        })),
    agents: (mod) => {
      const s = useBolsterHqStore.getState();
      return s.agents
        .filter(
          (a) =>
            canUserSeeAgent(a, s.currentUserId) && (!a.private || mod.isAuthor),
        )
        .map(({ id, name, handle, status, task }) => ({
          id,
          name,
          handle,
          status,
          task,
        }));
    },
    channels: (mod) =>
      visibleChannels(mod).map(({ id, name, desc, unread }) => ({
        id,
        name,
        desc,
        unread,
      })),
    messages: (mod, query) => {
      const id = requireChannel(mod, query.channelId);
      return (useBolsterHqStore.getState().messages[id] ?? [])
        .slice(-200)
        .map((m) => ({
          id: m.id,
          author: m.author,
          isAgent: m.isAgent,
          time: m.time,
          text: m.text,
          replyCount: m.replies.length,
        }));
    },
    tasks: (mod) => {
      const s = useBolsterHqStore.getState();
      const channels = new Set(visibleChannels(mod).map((c) => c.id));
      return s.tasks
        .filter((t) =>
          t.channelId
            ? channels.has(t.channelId)
            : mod.isAuthor && t.assigneeId === s.currentUserId,
        )
        .map(({ id, title, status, assigneeId, due, channelId }) => ({
          id,
          title,
          status,
          assigneeId,
          due,
          channelId,
        }));
    },
    files: listFiles,
    file: (mod, query) => readFile(mod, query.path),
    lists: visibleLists,
    items: (mod, query) => {
      const list = visibleLists(mod).find((l) => l.id === query.listId);
      if (!list) throw new Error("That list is not available to this mod");
      const { items, loadItems } = useWorkflows.getState();
      // Loaded on first use. A watch hears about them when they arrive.
      if (!items[list.id]) void loadItems(list.id).catch(() => {});
      return (items[list.id] ?? []).map(({ id, values, createdAt }) => ({
        id,
        values,
        createdAt,
      }));
    },
    workflows: (mod) => {
      const channels = new Set(visibleChannels(mod).map((c) => c.id));
      return useWorkflows
        .getState()
        .workflows.filter((w) => channels.has(w.channelId))
        .map((w) => ({
          id: w.id,
          name: w.name,
          channelId: w.channelId,
          enabled: w.enabled,
          isForm: w.definition.trigger.type === "form.submitted",
        }));
    },
    where: (mod) => {
      const { view, activeChannelId: channelId } = useBolsterHqStore.getState();
      const known = view === "channel" && maySee(mod, { channelId });
      return { view, channelId: known ? channelId : null };
    },
  };

/** Everything `hq.do` can do, through the same store actions the screens use. */
export const actions: Record<string, (mod: RunningMod, args: Args) => unknown> =
  {
    sendMessage: (mod, args) => {
      const id = requireChannel(mod, args.channelId);
      if (!text(args.text).trim()) throw new Error("The message is empty");
      void useBolsterHqStore.getState().sendText(id, text(args.text));
    },
    addTask: (mod, args) => {
      const s = useBolsterHqStore.getState();
      if (!text(args.title).trim()) throw new Error("The task needs a title");
      s.addChannelTask(
        args.channelId ? requireChannel(mod, args.channelId) : null,
        text(args.title),
        text(args.assigneeId) || s.currentUserId,
        text(args.due) || "Today",
      );
    },
    updateTask: (mod, args) => {
      const id = requireTask(mod, args.taskId);
      if (args.title !== undefined && !text(args.title).trim())
        throw new Error("The task needs a title");
      useBolsterHqStore.getState().updateTask(id, {
        ...(args.title !== undefined ? { title: text(args.title).trim() } : {}),
        ...(args.status !== undefined
          ? { status: requireStatus(args.status) }
          : {}),
        ...(args.assigneeId !== undefined
          ? { assigneeId: requirePerson(args.assigneeId) }
          : {}),
        ...(args.due !== undefined ? { due: text(args.due) } : {}),
        ...(args.channelId !== undefined
          ? { channelId: requireChannel(mod, args.channelId) }
          : {}),
      });
    },
    saveFile: async (mod, args) => {
      const file = await modServer.files.save(mod, {
        path: args.path ? text(args.path) : undefined,
        title: args.title === undefined ? undefined : text(args.title),
        text: args.text === undefined ? undefined : text(args.text),
      });
      // Now, so that the mod can open the page it just made.
      fileActions.put(file);
      return { path: pathOf(file) };
    },
    toggleTask: (mod, args) => {
      useBolsterHqStore
        .getState()
        .toggleTaskDone(requireTask(mod, args.taskId));
    },
    saveItem: async (mod, args) => {
      const list = visibleLists(mod).find((l) => l.id === args.listId);
      if (!list) throw new Error("That list is not available to this mod");
      await workflowApi.saveItem(
        list.id,
        args.itemId ? text(args.itemId) : null,
        (args.values ?? {}) as Record<string, string>,
      );
    },
    submitForm: async (mod, args) => {
      const seen = reads.workflows(mod, {}) as { id: string }[];
      if (!seen.some((w) => w.id === args.workflowId))
        throw new Error("That form is not available to this mod");
      await workflowApi.submitForm(
        text(args.workflowId),
        (args.values ?? {}) as Record<string, string>,
      );
    },
    open: (mod, args) => {
      const s = useBolsterHqStore.getState();
      if (args.channelId) s.openChannel(requireChannel(mod, args.channelId));
      else if (args.filePath) {
        const file = fileFor(mod, args.filePath);
        if (!file) throw new Error("That page is not available");
        s.openFile(file.id);
      } else if (mod.manifest.pages.some((p) => p.id === args.page))
        s.openModPage(`${mod.id}/${args.page}`);
      else if (args.view === "canvas" || args.view === "myday")
        s.switchView(args.view);
      else throw new Error("There is no such screen");
    },
  };

/** Runs `check` whenever something a mod can read may have changed. */
export function onDataChange(check: () => void): () => void {
  const stops = [
    useBolsterHqStore.subscribe(check),
    useWorkflows.subscribe(check),
    useFiles.subscribe((s, before) => {
      if (s.files !== before.files || s.inPage !== before.inPage) check();
    }),
    useOpenFile.subscribe((s, before) => {
      if (s.fileId !== before.fileId || s.panel !== before.panel) check();
    }),
  ];
  return () => {
    for (const stop of stops) stop();
  };
}
