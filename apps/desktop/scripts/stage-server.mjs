// Collect the built server and its one dependency into staged/server, the way it ships inside the app.
import { cpSync, mkdirSync, rmSync } from "node:fs";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "../../..");
const server = path.join(root, "apps/server");
const out = path.resolve(import.meta.dirname, "../staged/server");
rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
for (const name of ["dist", "public", "package.json"]) cpSync(path.join(server, name), path.join(out, name), { recursive: true });
cpSync(path.join(root, "node_modules/nodemailer"), path.join(out, "node_modules/nodemailer"), { recursive: true });
