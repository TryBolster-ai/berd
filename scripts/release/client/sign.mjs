#!/usr/bin/env node
// Signs what `describe.mjs` says of a release, so that apps take it. The screens of the app
// can do more than a website: read files, start programs. So an app only takes screens
// signed with the key that belongs to the one inside it, and whoever could change HQ's
// server alone could still not get anything onto people's computers.
//
//   HQ_UPDATE_KEY=… node scripts/release/client/sign.mjs dist
//
// Without the key nothing is signed. HQ is released as always then, tabs see the release,
// and apps are not offered it.
import { execFileSync } from "node:child_process";
import { createHash, createPublicKey, verify } from "node:crypto";
import { readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";
import { RELEASE, RELEASE_FILES, SIGNATURE } from "./describe.mjs";

const ROOT = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../../..",
);
export const PUBLIC_KEY_FILE = "src-tauri/hq-update-key.pub";

/** Tauri keeps keys and signatures as minisign files, once more in base64. */
const secondLine = (file) =>
  Buffer.from(
    Buffer.from(file.trim(), "base64").toString("utf8").split("\n")[1] ?? "",
    "base64",
  );
const KEY_AS_DER = Buffer.from("302a300506032b6570032100", "hex");

/** The same check the app does. */
export function isSignedBy(publicKey, signature, data) {
  const key = secondLine(publicKey);
  const signed = secondLine(signature);
  if (key.length !== 42 || signed.length !== 74) return false;
  return verify(
    null,
    createHash("blake2b512").update(data).digest(),
    createPublicKey({
      key: Buffer.concat([KEY_AS_DER, key.subarray(10)]),
      format: "der",
      type: "spki",
    }),
    signed.subarray(10),
  );
}

/** @returns whether the release is signed now. Not when the key is another one than the
    app's: no app would take it, and it must not say that it is for them. */
export function sign(dist, { key, publicKey }) {
  const file = path.join(dist, RELEASE_FILES);
  execFileSync(
    path.join(ROOT, "node_modules/.bin/tauri"),
    ["signer", "sign", file],
    {
      env: {
        ...process.env,
        TAURI_SIGNING_PRIVATE_KEY: key,
        TAURI_SIGNING_PRIVATE_KEY_PASSWORD: "",
      },
      // It prints the signature, which is of no use in a log.
      stdio: ["ignore", "ignore", "inherit"],
    },
  );
  const signature = path.join(dist, SIGNATURE);
  if (
    !isSignedBy(publicKey, readFileSync(signature, "utf8"), readFileSync(file))
  ) {
    rmSync(signature);
    return false;
  }
  const release = path.join(dist, RELEASE);
  const said = JSON.parse(readFileSync(release, "utf8"));
  writeFileSync(release, JSON.stringify({ ...said, signed: true }));
  return true;
}

// None of this stops a release, or nobody could release HQ between the moment that the key
// is made and the moment that its public half is on main.
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const dist = path.resolve(process.argv[2] ?? "dist");
  const key = process.env.HQ_UPDATE_KEY?.trim();
  const publicKey = readFileSync(path.join(ROOT, PUBLIC_KEY_FILE), "utf8");
  let isSigned = false;
  try {
    isSigned = Boolean(key) && sign(dist, { key, publicKey });
  } catch (err) {
    // A key that is damaged. What the error says never has the key in it.
    console.log(err.message);
    rmSync(path.join(dist, SIGNATURE), { force: true });
  }
  if (isSigned) console.log("Signed. Apps are offered this release.");
  else
    console.log(
      `Apps are not offered this release: ${key ? `HQ_UPDATE_KEY does not belong to ${PUBLIC_KEY_FILE}` : "there is no HQ_UPDATE_KEY"}.`,
    );
}
