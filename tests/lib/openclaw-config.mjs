// Stands in for the image's `openclaw config` command while a test runs OpenClaw's start command (start-command.ts).
// It keeps openclaw.json as plain JSON and takes any setting; the real one also checks each against OpenClaw's
// schema, which only the image can. JavaScript and not TypeScript, because each start calls it four times and
// stripping the types takes longer than all it does.
import fs from 'node:fs';

// Called as `node <this file> /app/dist/index.js config <verb> …`.
const [verb, ...args] = process.argv.slice(4);
const file = process.env.OPENCLAW_CONFIG_PATH;
const config = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : {};

/** The object that holds the last key of a dotted path, and that key. */
function at(dotted) {
  const keys = dotted.split('.');
  const last = keys.pop();
  let holder = config;
  for (const key of keys) holder = holder[key] ??= {};
  return [holder, last];
}

if (verb === 'get') {
  const [holder, key] = at(args[0]);
  if (holder[key] === undefined) process.exit(1);
  console.log(typeof holder[key] === 'string' ? holder[key] : JSON.stringify(holder[key]));
} else if (verb === 'set' && args[0] === '--batch-json') {
  for (const { path, value } of JSON.parse(args[1])) {
    const [holder, key] = at(path);
    holder[key] = value;
  }
  fs.writeFileSync(file, JSON.stringify(config));
} else if (verb === 'unset') {
  const [holder, key] = at(args[0]);
  if (!(key in holder)) process.exit(1);
  delete holder[key];
  fs.writeFileSync(file, JSON.stringify(config));
} else if (verb !== 'validate') {
  console.error(`no stand-in for: openclaw config ${verb}`);
  process.exit(64);
}
