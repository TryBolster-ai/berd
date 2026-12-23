# Office editors for HQ

This folder makes the editors that HQ opens documents, spreadsheets and slides in. It is
a program of its own. HQ gives it out on an address of its own and shows it in a frame.
HQ works without it too: then such files are offered as a download.

## Licence

Everything in this folder is under the GNU Affero General Public License, version 3, see
[LICENSE](LICENSE). The rest of the repository is not. That is why the two are kept
apart: HQ contains nothing from this folder and knows nothing about the inside of the
editors. The two only exchange the messages that are listed in
[src/conversation.js](src/conversation.js). Keep it that way: whatever uses an internal
name of the editors belongs in here.

Whoever uses the editors over a network may have the source code of what runs there.
"About" in the editors names who made them and links to `source.zip`, which the build
puts beside them. It holds this folder. Do not remove that page or the link.

The editors come without the logo of ONLYOFFICE, and HQ does not add one.

## Where the editors come from

| What | Made by | Taken from |
| --- | --- | --- |
| The editors | Ascensio System SIA (ONLYOFFICE), carried on by [Euro-Office](https://github.com/Euro-Office), with changes by CryptPad | <https://github.com/cryptpad/onlyoffice-editor> |
| `x2t`, which turns files into the editors' own form and back | Ascensio System SIA (ONLYOFFICE), with changes by CryptPad | <https://github.com/cryptpad/onlyoffice-x2t-wasm> |

Both pages have the whole source code, and say how to build it and how to see what
CryptPad changed. The build here takes what they publish as a release.
[build/sources.mjs](build/sources.mjs) names the exact versions, with size and sha256.

The fonts are free ones. The archive also holds Arial and Calibri, which may not be
passed on. They are left out and drawn with Arimo and Carlito, which are exactly as wide.
`editors/fonts/LICENCES.txt` in the result lists the licence of every font.

## Building

    node office/build.mjs

This needs Node 24 or later and nothing else, also in the image `node:24-alpine`. The
first time it fetches 625 MB and takes some minutes. The archives stay in `office/.cache`
(about 1 GB with what was made of them), so after that it takes a second. The result is in
`office/dist` (about 240 MB). Neither folder belongs in git.

The same sources always give the same version, which is the name of the folder in `dist`.
Browsers keep that folder for good, and only ask for `host.html` again.

HQ's server gives out `office/dist` on the port after its own. These settings change that:

- `BOLSTER_HQ_OFFICE_DIR`: another folder
- `BOLSTER_HQ_OFFICE_PORT`: another port
- `BOLSTER_HQ_OFFICE_ORIGIN`: the address that browsers reach it at, for example
  `https://office.example.com`. Needed when HQ is behind a proxy. It must not be the
  address of HQ itself, because another address is what keeps the editors away from
  whoever is signed in there.

## What HQ changes, and why

- [build/contents.mjs](build/contents.mjs): what is left out.
- [build/patches.mjs](build/patches.mjs): the few places in the editors' own files that
  are changed, each with its reason. A patch that no longer fits stops the build.
- `src/`: the program around the editors.

| Folder | What it does |
| --- | --- |
| `src/conversation.js` | Everything HQ and the frame say to each other. |
| `src/main.js`, `src/file.js` | One frame, one file. |
| `src/list/` | Plays the editors' server on top of the list of changes that HQ keeps. |
| `src/editor/` | Starts the editor, how it looks, its keys, and mistakes of the editor that are mended from outside. |
| `src/commands/` | What an agent can do in a file, one file for each kind. |
| `src/files/` | Reads and writes files around the converter: macros, pictures, and what the converter gets wrong. |
| `src/converter/` | Runs the converter in a worker that is thrown away after each file. |

The browser runs these files as they are. There is no bundler.

## A new version of the editors

1. Put the new address, size and sha256 in `build/sources.mjs`.
2. Run the build. It stops at a patch that no longer fits, a font nobody has looked at, or
   a list of fonts in another form, and says which.
3. Run the tests: `node --test office/tests/*.test.mjs`.
4. Open a file of each kind with two people, and try what `src/editor/undo.js`,
   `typing.js`, `cells.js`, `heldKeys.js`, `write.js` and `clipboard.js` mend. These use
   names from the inside of the editors, like `engine.js`. The build cannot check those.
