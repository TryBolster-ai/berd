// @vitest-environment jsdom
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import { useBolsterHqStore } from "../../store/useBolsterHqStore";
import { fileApi } from "../api";
import { ShareDialog } from "../panels/ShareDialog";
import type { HqFile } from "../types";

const file = {
  id: "file-1",
  title: "Plan",
  kind: "page",
  parentId: null,
  role: "owner",
  access: "private",
  everyone: null,
  ownerId: "ana",
} as unknown as HqFile;
const person = (id: string, name: string) => ({ id, name, handle: `@${id}` });
let share: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  share = vi.spyOn(fileApi, "share").mockResolvedValue({ file } as never);
  vi.spyOn(fileApi, "people").mockResolvedValue({
    people: [{ personId: "ana", role: "owner" }],
  } as never);
  useBolsterHqStore.setState({
    currentUserId: "ana",
    people: [person("ana", "Ana Torres"), person("ben", "Ben Okafor")],
  } as never);
});

const chooseBen = (onClose: () => void) => {
  render(<ShareDialog file={file} onClose={onClose} />);
  const field = screen.getByRole("combobox", { name: "Add people" });
  fireEvent.change(field, { target: { value: "Ben" } });
  fireEvent.keyDown(field, { key: "Enter" });
  expect(screen.getByLabelText("Leave out Ben Okafor")).toBeTruthy();
};

it("adds who was chosen when it is closed with Done", async () => {
  const onClose = vi.fn();
  chooseBen(onClose);
  fireEvent.click(screen.getByRole("button", { name: "Done" }));
  expect(onClose).toHaveBeenCalled();
  await waitFor(() =>
    expect(share).toHaveBeenCalledWith("file-1", { people: { ben: "editor" } }),
  );
  expect(share).toHaveBeenCalledTimes(1);
});

it("adds nobody when it is closed with the cross", () => {
  const onClose = vi.fn();
  chooseBen(onClose);
  fireEvent.click(screen.getByRole("button", { name: /close/i }));
  expect(onClose).toHaveBeenCalled();
  expect(share).not.toHaveBeenCalled();
});
