import { mkdirSync } from "node:fs";
import { resolve } from "node:path";

// Each test file runs in its own process. Put temporary mongod files on the
// project drive, which may have much more space than the system temp folder.
const root = resolve("data", "test-tmp");
mkdirSync(root, { recursive: true });
process.env.TMPDIR = process.env.TEMP = process.env.TMP = root;
