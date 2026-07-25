/**
 * Module resolution hooks for the Node test runner.
 *
 * The app is written for a bundler: it imports `./query` without an extension
 * and `@/lib/...` via a tsconfig path alias. Node's ESM resolver does neither,
 * so integration tests that import the real service layer need this shim. It
 * only maps specifiers to files — no transformation; `--experimental-strip-types`
 * handles the TypeScript.
 */
import { existsSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import { dirname, resolve as resolvePath } from "node:path";

const SRC = resolvePath(fileURLToPath(import.meta.url), "..", "..", "src");
const EXTENSIONS = [".ts", ".tsx", ".mts", ".js", ".mjs"];

/** Returns the first existing candidate path for a bare specifier, or null. */
function findFile(base) {
  if (existsSync(base) && !base.endsWith("/")) {
    // Only accept a direct hit when it names a file with an extension.
    if (EXTENSIONS.some(e => base.endsWith(e))) return base;
  }
  for (const ext of EXTENSIONS) {
    const candidate = `${base}${ext}`;
    if (existsSync(candidate)) return candidate;
  }
  for (const ext of EXTENSIONS) {
    const candidate = resolvePath(base, `index${ext}`);
    if (existsSync(candidate)) return candidate;
  }
  return null;
}

export async function resolve(specifier, context, nextResolve) {
  if (specifier.startsWith("@/")) {
    const found = findFile(resolvePath(SRC, specifier.slice(2)));
    if (found) return { url: pathToFileURL(found).href, shortCircuit: true };
  }

  if (specifier.startsWith(".") && context.parentURL?.startsWith("file:")) {
    const parentDir = dirname(fileURLToPath(context.parentURL));
    const found = findFile(resolvePath(parentDir, specifier));
    if (found) return { url: pathToFileURL(found).href, shortCircuit: true };
  }

  try {
    return await nextResolve(specifier, context);
  } catch (error) {
    // Package subpaths that a bundler resolves extensionlessly (`next/headers`)
    // are not exported that way for Node's ESM resolver. Retry with the
    // extension before giving up, so importing app modules that touch the Next
    // runtime does not fail at resolution time.
    if (error?.code === "ERR_MODULE_NOT_FOUND" && !specifier.startsWith(".") && !specifier.endsWith(".js")) {
      return nextResolve(`${specifier}.js`, context);
    }
    throw error;
  }
}
