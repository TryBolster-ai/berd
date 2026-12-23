import { fileApi } from "../../api";
import { titleOf } from "../../types";
import { useFiles } from "../../useFiles";
import type { OfficeStep } from "./conversation";

/* An agent can put a picture that is a file in HQ into the open file. It names the file by
   its id. The frame knows no file but its own, so HQ hands it the picture along with the
   step. It is fetched as the person who asked, so nobody gets to see one that way that
   they could not open. */

export async function withPictures(steps: OfficeStep[]): Promise<OfficeStep[]> {
  return Promise.all(
    steps.map(async (step) =>
      typeof step.picture === "string"
        ? { ...step, picture: await pictureOf(step.picture) }
        : step,
    ),
  );
}

async function pictureOf(id: string) {
  const file = useFiles.getState().files[id];
  const blob = await fileApi.bytes(id).catch(() => {
    throw new Error("A picture for this could not be opened.");
  });
  if (!blob.type.startsWith("image/"))
    throw new Error(
      `${file ? titleOf(file) : "One of the files"} is not a picture.`,
    );
  return blob;
}
