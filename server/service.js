#!/usr/bin/env node
process.env.PGEXPLORER_MODE = "service";
await import("./index.js");
