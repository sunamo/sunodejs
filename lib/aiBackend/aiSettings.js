"use strict";
// The one AI choice shared by every app that drives a browser (specification: docs/ai-backend.md of the global rules).
// It lives in Settings/ai-backend.json of the pseudo-app "SharedAi" and is read before every run, not only at start.
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.AI_BACKENDS = void 0;
exports.aiSettingsFile = aiSettingsFile;
exports.normalizeAiSettings = normalizeAiSettings;
exports.readAiSettings = readAiSettings;
exports.writeAiSettings = writeAiSettings;
const fs_1 = __importDefault(require("fs"));
const path_1 = __importDefault(require("path"));
const AppData_1 = require("../AppData");
exports.AI_BACKENDS = ["claude-in-chrome", "claude-code", "sunamo"];
const APP_NAME = "SharedAi";
const FILE_NAME = "ai-backend.json";
/** Path of the shared settings file; `SHARED_AI_SETTINGS_FILE` overrides it (tests). */
function aiSettingsFile() {
    return process.env.SHARED_AI_SETTINGS_FILE || path_1.default.join((0, AppData_1.getFolder)(APP_NAME, "Settings"), FILE_NAME);
}
/** Turns anything read from the file into valid settings; a missing or unknown value means Claude in Chrome. */
function normalizeAiSettings(raw) {
    const value = (raw && typeof raw === "object" ? raw : {});
    return {
        backend: exports.AI_BACKENDS.includes(value.backend) ? value.backend : "claude-in-chrome",
        sunamoToken: typeof value.sunamoToken === "string" ? value.sunamoToken : "",
    };
}
/** The whole JSON object of the file; a missing file is empty, a broken one throws (so it is never silently overwritten). */
async function readRaw(file) {
    let text;
    try {
        text = await fs_1.default.promises.readFile(file, "utf8");
    }
    catch (e) {
        if (e.code === "ENOENT")
            return {};
        throw e;
    }
    return JSON.parse(text.replace(/^﻿/, "") || "{}");
}
/** Reads the current choice; call it before every run. */
async function readAiSettings(file = aiSettingsFile()) {
    return normalizeAiSettings(await readRaw(file));
}
/** Changes only the given values (keys added by other apps stay) and writes atomically: temp file, then rename. */
async function writeAiSettings(patch, file = aiSettingsFile()) {
    const raw = await readRaw(file);
    const next = normalizeAiSettings({ ...raw, ...patch });
    await fs_1.default.promises.mkdir(path_1.default.dirname(file), { recursive: true });
    const temp = `${file}.${process.pid}.${Date.now()}.tmp`;
    await fs_1.default.promises.writeFile(temp, JSON.stringify({ ...raw, ...next }, null, 2), "utf8");
    await fs_1.default.promises.rename(temp, file);
    return next;
}
