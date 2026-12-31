import { randomBytes, randomUUID } from "node:crypto";
import { readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { isAbsolute } from "node:path";

function epochFile(): string {
  const path = process.env.AUTH_EPOCH_FILE;
  if (!path || !isAbsolute(path)) {
    throw new Error("AUTH_EPOCH_FILE must be an absolute path");
  }
  return path;
}

export function writeNewEpoch(): string {
  const path = epochFile();
  const temp = `${path}.${randomUUID()}`;
  const epoch = randomBytes(32).toString("base64url");
  try {
    writeFileSync(temp, epoch, { flag: "wx", mode: 0o600 });
    renameSync(temp, path);
  } finally {
    rmSync(temp, { force: true });
  }
  return epoch;
}

export function readEpoch(): string | null {
  try {
    return readFileSync(epochFile(), "utf8").trim() || null;
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === "ENOENT") {
      return null;
    }
    throw error;
  }
}
