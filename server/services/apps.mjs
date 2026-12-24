/**
 * What HQ itself runs on, as apps. What an app is, is described in
 * server/apps/index.mjs.
 *
 * They are listed with the rest so that Apps shows everything HQ is connected to. Each
 * is set up on its own page in Settings, keys and all, because it takes more than a key:
 * a wrong Google setting locks everybody out, and another bucket leaves the files behind.
 */
export function ownApps({ googleSso, blobStore }) {
  return [
    {
      id: "google-sign-in",
      name: "Google sign-in",
      description: "People sign in to HQ with their company Google account.",
      settings: "members",
      async connections() {
        const { configured, allowedDomains } = await googleSso.getConfig();
        if (!configured) return [];
        const name = allowedDomains.map((d) => `@${d}`).join(", ");
        return [{ id: "sso", name: name || "Any Google account" }];
      },
    },
    {
      id: "s3",
      name: "File storage",
      description:
        "Keeps files in Amazon S3, Cloudflare R2 or MinIO instead of on HQ's own disk.",
      settings: "storage",
      async connections() {
        const { s3Configured, keysMissing, keysUnreadable, bucket, fixed } =
          await blobStore.getPublicS3Status();
        const connection = { id: "bucket", name: bucket, fixed };
        if (s3Configured) return [connection];
        // It used to look as if nothing had been set up, right after somebody did.
        return keysMissing
          ? [
              {
                ...connection,
                status: "broken",
                note: keysUnreadable
                  ? "HQ cannot read its saved keys, so no file can be stored. Put both in again."
                  : "Its keys are missing. Until they are there, new files stay on HQ's own disk.",
              },
            ]
          : [];
      },
    },
  ];
}
