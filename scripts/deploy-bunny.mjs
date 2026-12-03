// Sync the built site in `_site` to a Bunny Storage zone over its HTTP API:
// upload every file, then delete remote files that no longer exist locally.
//
// Environment:
//   BUNNY_STORAGE_ZONE      storage zone name
//   BUNNY_STORAGE_PASSWORD  storage zone password
//   BUNNY_STORAGE_HOST      storage region host, e.g. storage.bunnycdn.com
import { readdir, readFile } from "node:fs/promises";
import { join, relative, sep } from "node:path";

const SITE_DIR = "_site";
const { BUNNY_STORAGE_ZONE, BUNNY_STORAGE_PASSWORD, BUNNY_STORAGE_HOST } =
  process.env;

if (!BUNNY_STORAGE_ZONE || !BUNNY_STORAGE_PASSWORD || !BUNNY_STORAGE_HOST) {
  console.error("Bunny storage environment variables are not set.");
  process.exit(1);
}

const base = `https://${BUNNY_STORAGE_HOST}/${BUNNY_STORAGE_ZONE}/`;
const headers = { AccessKey: BUNNY_STORAGE_PASSWORD };

async function request(method, path, body) {
  const response = await fetch(base + path, {
    method,
    headers,
    body,
    signal: AbortSignal.timeout(60_000),
  });
  if (!response.ok) {
    throw new Error(`${method} /${path} failed: ${response.status}`);
  }
  return response;
}

async function localFiles(dir) {
  const files = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...(await localFiles(full)));
    } else {
      files.push(relative(SITE_DIR, full).split(sep).join("/"));
    }
  }
  return files;
}

async function remoteFiles(path = "") {
  const listing = await (await request("GET", path)).json();
  const files = [];
  for (const item of listing) {
    const name = path + item.ObjectName;
    if (item.IsDirectory) {
      files.push(...(await remoteFiles(`${name}/`)));
    } else {
      files.push(name);
    }
  }
  return files;
}

const local = await localFiles(SITE_DIR);
for (const file of local) {
  await request("PUT", file, await readFile(join(SITE_DIR, file)));
  console.log(`uploaded ${file}`);
}

const keep = new Set(local);
for (const file of await remoteFiles()) {
  if (!keep.has(file)) {
    await request("DELETE", file);
    console.log(`deleted ${file}`);
  }
}

console.log(`Synced ${local.length} files.`);
