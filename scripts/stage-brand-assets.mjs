// `pnpm brand:assets`: brings Bolster's licensed font and icons into this checkout
// again, even when it has them. Starting or building HQ does it when they are missing
// or old, see brand/vite-plugin.mjs.
import { stageBrandAssets } from "./brand/assets.mjs";

const staged = stageBrandAssets();
console.log(`Staged ${staged.fonts} fonts and ${staged.icons} icons`);
