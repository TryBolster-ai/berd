/* Which websites can be shown inside a page, and how. Only these: a frame can hold
   anything, also a copy of a sign-in page. For the same reason the address of the
   frame is put together here from its parts and never taken over as it was pasted. */

export interface EmbedFrame {
  /** What people call the website. */
  name: string;
  /** What the frame shows. A gist has no page for this, only a script. */
  src?: string;
  doc?: string;
  /** Its height until someone changes it: a share of the width, or pixels. */
  ratio?: number;
  height?: number;
}

const VIDEO = 9 / 16;
const code = encodeURIComponent;
/** A part of an address as people read it. One with a stray "%" stays as it is: this is
    asked while a page is drawn, where an error would close the page for everyone. */
const plain = (part: string) => {
  try {
    return decodeURIComponent(part);
  } catch {
    return part;
  }
};

type Reader = (url: URL, parts: string[]) => EmbedFrame | null;

/** Google's own files: the same address with another ending shows only the file. */
const googleFile: Reader = (url, parts) => {
  const [kind, d, ...rest] = parts;
  const name = {
    document: "Google Docs",
    spreadsheets: "Google Sheets",
    presentation: "Google Slides",
    forms: "Google Forms",
  }[kind];
  if (!name || d !== "d") return null;
  const isPublic = rest[0] === "e";
  const id = isPublic ? rest[1] : rest[0];
  if (!id) return null;
  const base = `https://docs.google.com/${kind}/d/${isPublic ? "e/" : ""}${code(id)}`;
  const look = {
    document: isPublic ? "pub?embedded=true" : "preview",
    spreadsheets: isPublic ? "pubhtml?widget=true" : "preview",
    presentation: "embed",
    forms: "viewform?embedded=true",
  }[kind];
  const gid = /gid=(\d+)/.exec(url.href)?.[1];
  const sheet = kind === "spreadsheets" && gid ? `#gid=${gid}` : "";
  return {
    name,
    src: `${base}/${look}${sheet}`,
    ...(kind === "presentation" ? { ratio: 0.6 } : { height: 560 }),
  };
};

const youtube: Reader = (url, parts) => {
  const id =
    url.hostname === "youtu.be"
      ? parts[0]
      : parts[0] === "watch"
        ? url.searchParams.get("v")
        : ["shorts", "live", "embed"].includes(parts[0])
          ? parts[1]
          : null;
  const list = url.searchParams.get("list");
  const frame = "https://www.youtube-nocookie.com/embed";
  if (id && /^[\w-]{6,20}$/.test(id)) {
    const start = seconds(url.searchParams.get("t"));
    return {
      name: "YouTube",
      src: `${frame}/${id}${start ? `?start=${start}` : ""}`,
      ratio: VIDEO,
    };
  }
  return parts[0] === "playlist" && list
    ? {
        name: "YouTube",
        src: `${frame}/videoseries?list=${code(list)}`,
        ratio: VIDEO,
      }
    : null;
};

/** "90", "90s" and "1m30s" all say where a video starts. */
function seconds(time: string | null): number {
  const found = /^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s?)?$/.exec(time ?? "");
  if (!found) return 0;
  const [, h, m, s] = found.map((n) => Number(n ?? 0));
  return h * 3600 + m * 60 + s;
}

const maps: Reader = (url, parts) => {
  if (parts[0] !== "maps") return null;
  const frame = { name: "Google Maps", ratio: 0.6 };
  if (parts[1] === "embed")
    return {
      ...frame,
      src: `https://www.google.com${url.pathname}${url.search}`,
    };
  const [, lat, lng, zoom] =
    /@(-?[\d.]+),(-?[\d.]+),(\d+)?/.exec(url.pathname) ?? [];
  const at = parts.indexOf("place");
  const place =
    at > 0 && parts[at + 1]
      ? plain(parts[at + 1]).replace(/\+/g, " ")
      : (url.searchParams.get("q") ?? url.searchParams.get("query"));
  const q = place || (lat && `${lat},${lng}`);
  if (!q) return null;
  const near = place && lat ? `&ll=${lat},${lng}` : "";
  return {
    ...frame,
    src: `https://maps.google.com/maps?output=embed&q=${code(q)}${near}${zoom ? `&z=${zoom}` : ""}`,
  };
};

const SPOTIFY = ["track", "album", "playlist", "episode", "show", "artist"];

/** By the end of the host name, so that "www." and the names of teams work too. */
const HOSTS: [hosts: string[], read: Reader][] = [
  [["youtube.com", "youtu.be", "youtube-nocookie.com"], youtube],
  [
    ["vimeo.com"],
    (_url, parts) => {
      const at = parts.findIndex((p) => /^\d{5,}$/.test(p));
      if (at < 0) return null;
      const hash = /^[\da-f]{6,}$/.test(parts[at + 1] ?? "")
        ? `?h=${parts[at + 1]}`
        : "";
      return {
        name: "Vimeo",
        src: `https://player.vimeo.com/video/${parts[at]}${hash}`,
        ratio: VIDEO,
      };
    },
  ],
  [
    ["loom.com"],
    (_url, [kind, id]) =>
      ["share", "embed"].includes(kind) && id
        ? {
            name: "Loom",
            src: `https://www.loom.com/embed/${code(id)}`,
            ratio: VIDEO,
          }
        : null,
  ],
  [
    ["figma.com"],
    (url, [kind, id]) =>
      ["file", "design", "proto", "board", "slides"].includes(kind) && id
        ? {
            name: "Figma",
            src: `https://www.figma.com/embed?embed_host=share&url=${code(url.href)}`,
            height: 480,
          }
        : null,
  ],
  [["docs.google.com"], googleFile],
  [
    ["drive.google.com"],
    (url, parts) => {
      const id = parts[0] === "file" && parts[1] === "d" ? parts[2] : null;
      const folder = parts.includes("folders") ? parts.at(-1) : null;
      const src = id
        ? `https://drive.google.com/file/d/${code(id)}/preview`
        : folder
          ? `https://drive.google.com/embeddedfolderview?id=${code(folder)}#list`
          : null;
      return src && url ? { name: "Google Drive", src, height: 480 } : null;
    },
  ],
  [["google.com", "maps.google.com"], maps],
  [
    ["miro.com"],
    (_url, [app, board, id]) =>
      app === "app" && ["board", "live-embed"].includes(board) && id
        ? {
            name: "Miro",
            src: `https://miro.com/app/live-embed/${code(plain(id))}/`,
            height: 480,
          }
        : null,
  ],
  [
    ["codepen.io"],
    (_url, [user, kind, id]) =>
      ["pen", "embed", "full"].includes(kind) && id
        ? {
            name: "CodePen",
            src: `https://codepen.io/${code(user)}/embed/${code(id)}?default-tab=result`,
            height: 400,
          }
        : null,
  ],
  [
    ["gist.github.com"],
    (_url, [user, id]) =>
      user && /^[\da-f]{8,}$/.test(id ?? "")
        ? {
            name: "GitHub Gist",
            doc: `<base target="_blank"><style>body{margin:0}</style><script src="https://gist.github.com/${code(user)}/${id}.js"></script>`,
            height: 320,
          }
        : null,
  ],
  [
    ["open.spotify.com"],
    (_url, parts) => {
      const at = parts.findIndex((p) => SPOTIFY.includes(p));
      const id = parts[at + 1];
      return at >= 0 && id
        ? {
            name: "Spotify",
            src: `https://open.spotify.com/embed/${parts[at]}/${code(id)}`,
            height: ["track", "episode"].includes(parts[at]) ? 152 : 352,
          }
        : null;
    },
  ],
  [
    ["airtable.com"],
    (_url, parts) => {
      const ids = parts.filter((p) => /^(app|shr|tbl|viw)\w+$/.test(p));
      return ids.some((id) => id.startsWith("shr"))
        ? {
            name: "Airtable",
            src: `https://airtable.com/embed/${ids.join("/")}`,
            height: 533,
          }
        : null;
    },
  ],
  [
    ["typeform.com"],
    (url, [to, id]) =>
      to === "to" && id
        ? {
            name: "Typeform",
            src: `https://${url.hostname}/to/${code(id)}`,
            height: 500,
          }
        : null,
  ],
  [
    ["calendly.com"],
    (_url, [who, what]) =>
      who
        ? {
            name: "Calendly",
            src: `https://calendly.com/${[who, what].filter(Boolean).map(code).join("/")}`,
            height: 660,
          }
        : null,
  ],
];

/** How to show an address in the page, or null when it can only be a bookmark. */
export function embedFor(address: string): EmbedFrame | null {
  let url: URL;
  try {
    url = new URL(address);
  } catch {
    return null;
  }
  if (!/^https?:$/.test(url.protocol)) return null;
  const parts = url.pathname.split("/").filter(Boolean);
  for (const [hosts, read] of HOSTS)
    if (hosts.some((h) => url.hostname === h || url.hostname.endsWith(`.${h}`)))
      return read(url, parts);
  return null;
}
