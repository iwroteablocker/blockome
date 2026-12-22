/**
 * Packs builds for AMO, without sending anything anywhere. Every file is byte-for-byte
 * reproducible, so the listed build can be checked against its source.
 *
 *   node scripts/package-amo.mjs   -> dist/amo/block-ome-dev-<version>.xpi (phone checks)
 *                                     dist/amo/block-ome-<version>.xpi (release, unsigned)
 *                                     dist/amo/block-ome-<version>-source.zip (for the reviewer)
 */

import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdir, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { crc32, deflateRawSync } from "node:zlib";
import { build } from "./build.mjs";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
export const AMO_DIR = join(ROOT, "dist/amo");

const LOCAL_HEADER = 0x04034b50;
const CENTRAL_HEADER = 0x02014b50;
const END_OF_CENTRAL = 0x06054b50;
const ZIP_VERSION = 20;
const UTF8_NAMES = 0x0800;
const DEFLATE = 8;
/** 1980-01-01, the first date the format knows: a real one would differ on every build. */
const FIXED_DATE = 0x0021;

async function listFiles(dir) {
  const entries = await readdir(dir, { recursive: true, withFileTypes: true });
  return entries
    .filter((entry) => entry.isFile())
    .map((entry) => relative(dir, join(entry.parentPath, entry.name)).split(sep).join("/"))
    .sort();
}

/** The fields a file's own header and its entry in the central directory share. */
function sharedFields({ name, packed, size, checksum }) {
  const fields = Buffer.alloc(26);
  fields.writeUInt16LE(ZIP_VERSION, 0);
  fields.writeUInt16LE(UTF8_NAMES, 2);
  fields.writeUInt16LE(DEFLATE, 4);
  fields.writeUInt16LE(0, 6);
  fields.writeUInt16LE(FIXED_DATE, 8);
  fields.writeUInt32LE(checksum, 10);
  fields.writeUInt32LE(packed.length, 14);
  fields.writeUInt32LE(size, 18);
  fields.writeUInt16LE(name.length, 22);
  return fields;
}

const signature = (value) => {
  const bytes = Buffer.alloc(4);
  bytes.writeUInt32LE(value);
  return bytes;
};

/** A zip of a directory with sorted names and fixed dates. */
export async function zipDirectory(dir) {
  const locals = [];
  const centrals = [];
  let offset = 0;
  for (const file of await listFiles(dir)) {
    const data = await readFile(join(dir, file));
    const name = Buffer.from(file, "utf8");
    const packed = deflateRawSync(data, { level: 9 });
    const shared = sharedFields({ name, packed, size: data.length, checksum: crc32(data) });
    const local = Buffer.concat([signature(LOCAL_HEADER), shared, name, packed]);
    const tail = Buffer.alloc(14);
    tail.writeUInt32LE(offset, 10);
    const madeBy = Buffer.alloc(2);
    madeBy.writeUInt16LE(ZIP_VERSION);
    centrals.push(signature(CENTRAL_HEADER), madeBy, shared, tail, name);
    locals.push(local);
    offset += local.length;
  }
  const directory = Buffer.concat(centrals);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(END_OF_CENTRAL, 0);
  end.writeUInt16LE(locals.length, 8);
  end.writeUInt16LE(locals.length, 10);
  end.writeUInt32LE(directory.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, directory, end]);
}

/** The committed tree at HEAD, which is what the reviewer builds from. */
async function packSource(path) {
  await promisify(execFile)("git", ["-C", ROOT, "archive", "--format=zip", "-o", path, "HEAD"]);
}

/** Builds both targets and packs them with the source; resolves to the paths written. */
export async function packageForAmo() {
  const { version } = JSON.parse(await readFile(join(ROOT, "package.json"), "utf8"));
  await rm(AMO_DIR, { recursive: true, force: true });
  await mkdir(AMO_DIR, { recursive: true });
  const paths = {
    dev: join(AMO_DIR, `block-ome-dev-${version}.xpi`),
    release: join(AMO_DIR, `block-ome-${version}.xpi`),
    source: join(AMO_DIR, `block-ome-${version}-source.zip`),
  };
  for (const target of ["dev", "release"]) {
    const dir = join(ROOT, "dist", target);
    await build(target, dir);
    await writeFile(paths[target], await zipDirectory(dir));
  }
  await packSource(paths.source);
  return paths;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  for (const path of Object.values(await packageForAmo())) {
    const hash = createHash("sha256")
      .update(await readFile(path))
      .digest("hex");
    console.log(`${hash}  ${relative(ROOT, path)}`);
  }
}
