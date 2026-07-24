/** Entry point for `node --import`: installs the resolution hooks. */
import { register } from "node:module";
register("./resolver-hooks.mjs", import.meta.url);
