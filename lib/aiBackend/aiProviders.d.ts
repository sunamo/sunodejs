export interface AskOptions {
    signal?: AbortSignal;
    timeoutMs?: number;
}
/** A question the AI did not answer; `status` is the HTTP status of the sunamo.cz API, 0 = no answer at all. */
export declare class AiAskError extends Error {
    readonly status: number;
    constructor(message: string, status?: number);
}
/** Kills the process together with its children, so nothing stays running after a run. */
export declare function killTree(pid: number | undefined): void;
export interface ClaudeCodeOptions extends AskOptions {
    /** Executable and leading arguments, `claude` by default (tests pass a fake one). */
    command?: string[];
}
/** Asks `claude --print` with no tools and no MCP servers, the prompt on stdin, in an empty temporary working folder. */
export declare function askClaudeCode(prompt: string, { signal, timeoutMs, command }?: ClaudeCodeOptions): Promise<string>;
export interface SunamoOptions extends AskOptions {
    url?: string;
}
/** Asks the sunamo.cz AI with a token of the "ai.ask" scope; the token is never part of an error message. */
export declare function askSunamo(prompt: string, token: string, { signal, timeoutMs, url }?: SunamoOptions): Promise<string>;
