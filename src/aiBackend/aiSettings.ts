// The one AI choice shared by every app that drives a browser (specification: docs/ai-backend.md of the global rules).
// It lives in Settings/ai-backend.json of the pseudo-app "SharedAi" and is read before every run, not only at start.

import fs from "fs";
import path from "path";
import { getFolder } from "../AppData";

export const AI_BACKENDS = ["claude-in-chrome", "claude-code", "sunamo"] as const;
export type AiBackend = (typeof AI_BACKENDS)[number];
export interface AiSettings {
  backend: AiBackend;
  sunamoToken: string;
}

const APP_NAME = "SharedAi";
const FILE_NAME = "ai-backend.json";

/** Path of the shared settings file; `SHARED_AI_SETTINGS_FILE` overrides it (tests). */
export function aiSettingsFile(): string {
  return process.env.SHARED_AI_SETTINGS_FILE || path.join(getFolder(APP_NAME, "Settings"), FILE_NAME);
}

/** Turns anything read from the file into valid settings; a missing or unknown value means Claude in Chrome. */
export function normalizeAiSettings(raw: unknown): AiSettings {
  const value = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  return {
    backend: AI_BACKENDS.includes(value.backend as AiBackend) ? (value.backend as AiBackend) : "claude-in-chrome",
    sunamoToken: typeof value.sunamoToken === "string" ? value.sunamoToken : "",
  };
}

/** The whole JSON object of the file; a missing file is empty, a broken one throws (so it is never silently overwritten). */
async function readRaw(file: string): Promise<Record<string, unknown>> {
  let text: string;
  try {
    text = await fs.promises.readFile(file, "utf8");
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") return {};
    throw e;
  }
  return JSON.parse(text.replace(/^﻿/, "") || "{}");
}

/** Reads the current choice; call it before every run. */
export async function readAiSettings(file = aiSettingsFile()): Promise<AiSettings> {
  return normalizeAiSettings(await readRaw(file));
}

/** Changes only the given values (keys added by other apps stay) and writes atomically: temp file, then rename. */
export async function writeAiSettings(patch: Partial<AiSettings>, file = aiSettingsFile()): Promise<AiSettings> {
  const raw = await readRaw(file);
  const next = normalizeAiSettings({ ...raw, ...patch });
  await fs.promises.mkdir(path.dirname(file), { recursive: true });
  const temp = `${file}.${process.pid}.${Date.now()}.tmp`;
  await fs.promises.writeFile(temp, JSON.stringify({ ...raw, ...next }, null, 2), "utf8");
  await fs.promises.rename(temp, file);
  return next;
}
