export declare const AI_BACKENDS: readonly ["claude-code", "sunamo", "claude-in-chrome"];
export type AiBackend = (typeof AI_BACKENDS)[number];
export interface AiSettings {
    backend: AiBackend;
    sunamoToken: string;
}
/** Path of the shared settings file; `SHARED_AI_SETTINGS_FILE` overrides it (tests). */
export declare function aiSettingsFile(): string;
/** Turns anything read from the file into valid settings; a missing or unknown value means Claude Code. */
export declare function normalizeAiSettings(raw: unknown): AiSettings;
/** Reads the current choice; call it before every run. */
export declare function readAiSettings(file?: string): Promise<AiSettings>;
/** Changes only the given values (keys added by other apps stay) and writes atomically: temp file, then rename. */
export declare function writeAiSettings(patch: Partial<AiSettings>, file?: string): Promise<AiSettings>;
