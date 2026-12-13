import { createHash } from "node:crypto";
import {
  closeSync,
  constants,
  fstatSync,
  lstatSync,
  mkdirSync,
  openSync,
  readSync,
  realpathSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { isAbsolute, join, relative } from "node:path";
import { crc32, inflateSync } from "node:zlib";
import { validateEvidenceConfig } from "./lib.mjs";

const MAX_PNG_BYTES = 4 * 1024 * 1024;
const PNG_SIGNATURE = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

function existingPath(root, path) {
  const components = path.split("/");
  let current = root;
  for (const [index, component] of components.entries()) {
    current = join(current, component);
    const stat = lstatSync(current, { throwIfNoEntry: false });
    if (!stat) return null;
    if (stat.isSymbolicLink()) throw new Error("An output path uses a symbolic link.");
    if (index < components.length - 1) {
      if (!stat.isDirectory()) throw new Error("An output path component is not a directory.");
    } else if (!stat.isFile() || stat.nlink !== 1) {
      throw new Error("The screenshot must be a regular file with one link.");
    }
  }
  const resolved = realpathSync(current);
  const fromRoot = relative(root, resolved);
  if (isAbsolute(fromRoot) || fromRoot !== path) throw new Error("An output path leaves the workspace.");
  return resolved;
}

function requireEvidenceConfig(evidence) {
  if (!evidence) throw new Error("Visual evidence is not configured.");
  const errors = validateEvidenceConfig(evidence);
  if (errors.length) throw new Error(errors.join(" "));
}

export function prepareEvidenceCapture(workspace, evidence) {
  requireEvidenceConfig(evidence);
  const root = realpathSync(workspace);
  const outputs = evidence.scenarios.map(({ path }) => existingPath(root, path));
  // A test that passes without taking a fresh picture must not reuse one left
  // by a different test, by setup or by the previously checked revision.
  for (const path of outputs) {
    if (path) unlinkSync(path);
  }
}

function readScreenshot(root, path) {
  const source = existingPath(root, path);
  if (!source) throw new Error("The capture command did not produce this screenshot.");
  const fd = openSync(source, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const { size, dev, ino, nlink } = fstatSync(fd);
    const current = existingPath(root, path) && lstatSync(source);
    if (!current || current.dev !== dev || current.ino !== ino || nlink !== 1 || !current.isFile()) {
      throw new Error("The screenshot changed while it was being collected.");
    }
    if (!size || size > MAX_PNG_BYTES) throw new Error("The screenshot exceeds 4 MiB or is empty.");
    const bytes = Buffer.alloc(size + 1);
    let length = 0;
    while (length < bytes.length) {
      const read = readSync(fd, bytes, length, bytes.length - length, length);
      if (read === 0) break;
      length += read;
    }
    if (length !== size) throw new Error("The screenshot changed while it was being collected.");
    return bytes.subarray(0, length);
  } finally {
    closeSync(fd);
  }
}

// PNGs from ordinary browser captures are un-interlaced RGB or RGBA. Validate
// that subset, bound decompression and omit ancillary chunks such as metadata.
function screenshotPng(bytes, viewport) {
  if (!bytes.subarray(0, PNG_SIGNATURE.length).equals(PNG_SIGNATURE)) {
    throw new Error("The screenshot is not a PNG image.");
  }
  const critical = [PNG_SIGNATURE];
  const compressed = [];
  let hasHeader = false;
  let hasEnd = false;
  let hasClosedData = false;
  let offset = PNG_SIGNATURE.length;
  let stride = 0;
  while (offset + 12 <= bytes.length && !hasEnd) {
    const length = bytes.readUInt32BE(offset);
    const start = offset + 8;
    const end = start + length;
    const type = bytes.toString("latin1", offset + 4, start);
    if (end + 4 > bytes.length || !/^[A-Za-z]{2}[A-Z][A-Za-z]$/.test(type) ||
        crc32(bytes.subarray(offset + 4, end)) !== bytes.readUInt32BE(end)) {
      throw new Error("The screenshot contains an invalid PNG chunk.");
    }
    const data = bytes.subarray(start, end);
    const chunk = bytes.subarray(offset, end + 4);
    offset = end + 4;
    if (!hasHeader && type !== "IHDR") throw new Error("The screenshot is missing its PNG header.");
    if (type === "IHDR") {
      if (hasHeader || length !== 13) throw new Error("The screenshot has an invalid PNG header.");
      const color = data[9];
      if (data[8] !== 8 || ![2, 6].includes(color) || data.subarray(10).some(Boolean)) {
        throw new Error("The screenshot must be an 8-bit RGB or RGBA PNG without interlacing.");
      }
      if (data.readUInt32BE(0) !== viewport.width || data.readUInt32BE(4) !== viewport.height) {
        throw new Error(`The screenshot does not match the ${viewport.width} × ${viewport.height} viewport.`);
      }
      stride = 1 + viewport.width * (color === 6 ? 4 : 3);
      critical.push(chunk);
      hasHeader = true;
    } else if (type === "IDAT") {
      if (hasClosedData) throw new Error("The screenshot has nonconsecutive PNG data chunks.");
      compressed.push(data);
      critical.push(chunk);
    } else if (type === "IEND") {
      if (length !== 0 || !compressed.length) throw new Error("The screenshot has an invalid PNG ending.");
      critical.push(chunk);
      hasEnd = true;
    } else {
      if (type[0] === type[0].toUpperCase()) throw new Error("The screenshot contains an unsupported PNG chunk.");
      if (compressed.length) hasClosedData = true;
    }
  }
  if (!hasEnd || offset !== bytes.length) throw new Error("The screenshot has an incomplete PNG ending.");
  try {
    const data = Buffer.concat(compressed);
    const expectedSize = stride * viewport.height;
    const { buffer: pixels, engine } = inflateSync(data, { maxOutputLength: expectedSize, info: true });
    if (pixels.length !== expectedSize || engine.bytesWritten !== data.length) {
      throw new Error("Incorrect pixel data length.");
    }
    for (let row = 0; row < pixels.length; row += stride) {
      if (pixels[row] > 4) throw new Error("Invalid scanline filter.");
    }
  } catch {
    throw new Error("The screenshot contains invalid PNG pixel data.");
  }
  return Buffer.concat(critical);
}

export function collectEvidenceCapture({ workspace, directory, evidence, side, revision, round }) {
  requireEvidenceConfig(evidence);
  if ((side !== "before" && side !== "after") ||
      (side === "after" && (!Number.isSafeInteger(round) || round < 1))) {
    throw new Error("Visual evidence requires a baseline or a positive candidate round.");
  }
  const root = realpathSync(workspace);
  const output = join(directory, "evidence");
  mkdirSync(output, { recursive: true, mode: 0o700 });
  if (!lstatSync(output).isDirectory()) throw new Error("The evidence destination is not a directory.");
  const artifacts = [];
  const missing = [];
  for (const { id, label, path, viewport } of evidence.scenarios) {
    let png;
    try {
      png = screenshotPng(readScreenshot(root, path), viewport);
    } catch (error) {
      missing.push({ id, reason: error.code ? "The screenshot could not be read." : error.message });
      continue;
    }
    const artifactId = `evidence-${id}-${side}${side === "after" ? `-round${round}` : ""}`;
    const filename = `${artifactId}.png`;
    writeFileSync(join(output, filename), png, { mode: 0o600, flag: "wx" });
    artifacts.push({
      id: artifactId,
      kind: "screenshot",
      label,
      path: `evidence/${filename}`,
      pairId: id,
      side,
      viewport: { width: viewport.width, height: viewport.height },
      revision,
      sha256: createHash("sha256").update(png).digest("hex"),
      mime: "image/png",
      ...(side === "after" && { round }),
    });
  }
  return { artifacts, missing };
}
