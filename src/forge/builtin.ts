import type pg from "pg";
import type { CodeHost } from "../codehost/codehost.js";
import { createAssetsExtension } from "./assets.js";
import { createCombineExtension } from "./combine.js";
import type { Extension } from "./extension.js";

/** The extensions Forgequor ships with, given the database they keep their own tables in and the code host. */
export function builtInExtensions(pool: pg.Pool, codeHost: CodeHost): Extension[] {
  return [createAssetsExtension(pool), createCombineExtension(pool, codeHost)];
}
