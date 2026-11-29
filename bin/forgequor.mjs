#!/usr/bin/env node
// Registers tsx, then runs the TypeScript entry of the command.
import { register } from "tsx/esm/api";

register();
await import("../src/cli/main.ts");
