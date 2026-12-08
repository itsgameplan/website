// npm run db:local | npm run db:production — sets DATABASE_TARGET in .env.local (restart `npm run dev` after).
import { existsSync, readFileSync, writeFileSync } from "node:fs";

const target = process.argv[2];
if (target !== "local" && target !== "production") throw new Error("Usage: node scripts/db-target.mjs local|production");
const file = ".env.local";
const text = existsSync(file) ? readFileSync(file, "utf8") : "";
const next = /^DATABASE_TARGET=.*$/m.test(text) ? text.replace(/^DATABASE_TARGET=.*$/m, `DATABASE_TARGET=${target}`) : `${text.trimEnd()}\nDATABASE_TARGET=${target}\n`;
writeFileSync(file, next);
console.log(`DATABASE_TARGET=${target} (restart the dev server to apply)`);
