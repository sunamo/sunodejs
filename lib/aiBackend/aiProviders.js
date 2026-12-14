"use strict";
// The two text-only AIs of the agent loop: the local Claude Code CLI and the sunamo.cz API. Neither gets any tool.
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.AiAskError = void 0;
exports.killTree = killTree;
exports.askClaudeCode = askClaudeCode;
exports.askSunamo = askSunamo;
const child_process_1 = require("child_process");
const fs_1 = __importDefault(require("fs"));
const os_1 = __importDefault(require("os"));
const path_1 = __importDefault(require("path"));
const SUNAMO_ASK_URL = "https://cats.sunamo.cz/Claude/Ask";
const DEFAULT_TIMEOUT_MS = 150000;
/** A question the AI did not answer; `status` is the HTTP status of the sunamo.cz API, 0 = no answer at all. */
class AiAskError extends Error {
    constructor(message, status = 0) {
        super(message);
        this.status = status;
        this.name = "AiAskError";
    }
}
exports.AiAskError = AiAskError;
/** Kills the process together with its children, so nothing stays running after a run. */
function killTree(pid) {
    if (!pid)
        return;
    if (process.platform === "win32") {
        (0, child_process_1.spawn)("taskkill", ["/pid", String(pid), "/T", "/F"], { windowsHide: true, stdio: "ignore" }).on("error", (e) => console.error("taskkill failed", e));
        return;
    }
    try {
        process.kill(pid, "SIGKILL");
    }
    catch (e) {
        if (e.code !== "ESRCH")
            console.error("kill failed", e);
    }
}
/** Asks `claude --print` with no tools and no MCP servers, the prompt on stdin, in an empty temporary working folder. */
async function askClaudeCode(prompt, { signal, timeoutMs = DEFAULT_TIMEOUT_MS, command = ["claude"] } = {}) {
    if (signal?.aborted)
        throw new AiAskError("Stopped.");
    const cwd = await fs_1.default.promises.mkdtemp(path_1.default.join(os_1.default.tmpdir(), "sunamo-ai-"));
    try {
        return await new Promise((resolve, reject) => {
            const [file, ...lead] = command;
            const child = (0, child_process_1.spawn)(file, [...lead, "--print", "--safe-mode", "--no-session-persistence", "--strict-mcp-config", "--tools="], { cwd, windowsHide: true, stdio: ["pipe", "pipe", "pipe"] });
            let out = "";
            let err = "";
            let failure = "";
            const stop = (reason) => {
                failure = reason;
                killTree(child.pid);
            };
            const onAbort = () => stop("Stopped.");
            const timer = setTimeout(() => stop(`Claude Code did not answer within ${timeoutMs / 1000} s.`), timeoutMs);
            signal?.addEventListener("abort", onAbort, { once: true });
            const done = () => {
                clearTimeout(timer);
                signal?.removeEventListener("abort", onAbort);
            };
            child.stdout.on("data", (d) => (out += d.toString("utf8")));
            child.stderr.on("data", (d) => (err += d.toString("utf8")));
            child.stdin.on("error", (e) => (err += `\nstdin: ${e.message}`));
            child.on("error", (e) => {
                done();
                reject(new AiAskError(`Claude Code could not be started: ${e.message}`));
            });
            // "close" comes after the process has really ended, so the working folder can be removed.
            child.on("close", (code) => {
                done();
                if (failure)
                    reject(new AiAskError(failure));
                else if (code !== 0)
                    reject(new AiAskError(`Claude Code exited with code ${code}: ${(err || out).trim().slice(0, 500)}`));
                else
                    resolve(out.trim());
            });
            child.stdin.end(prompt, "utf8");
        });
    }
    finally {
        await fs_1.default.promises.rm(cwd, { recursive: true, force: true }).catch((e) => console.error(`cannot remove ${cwd}`, e));
    }
}
/** Text of a property of a JSON object body, whatever the letter case of its name. */
function property(body, name) {
    if (!body || typeof body !== "object")
        return undefined;
    const hit = Object.entries(body).find(([k]) => k.toLowerCase() === name);
    return typeof hit?.[1] === "string" ? hit[1] : undefined;
}
/** Asks the sunamo.cz AI with a token of the "ai.ask" scope; the token is never part of an error message. */
async function askSunamo(prompt, token, { signal, timeoutMs = DEFAULT_TIMEOUT_MS, url = SUNAMO_ASK_URL } = {}) {
    if (!token.trim())
        throw new AiAskError("The token for the sunamo.cz AI is missing.", 401);
    const limit = AbortSignal.timeout(timeoutMs);
    const controller = new AbortController();
    const abort = () => controller.abort();
    limit.addEventListener("abort", abort, { once: true });
    signal?.addEventListener("abort", abort, { once: true });
    if (signal?.aborted)
        controller.abort();
    try {
        let response;
        let raw;
        try {
            response = await fetch(url, {
                method: "POST",
                headers: { "Content-Type": "application/json", Authorization: `Bearer ${token.trim()}` },
                body: JSON.stringify(prompt),
                signal: controller.signal,
            });
            raw = (await response.text()).trim();
        }
        catch (e) {
            if (signal?.aborted)
                throw new AiAskError("Stopped.");
            throw new AiAskError(limit.aborted ? "sunamo.cz did not answer in time." : `sunamo.cz does not answer: ${e.message}`);
        }
        let body = raw;
        try {
            body = JSON.parse(raw);
        }
        catch {
            // A plain text body is the answer itself.
        }
        if (!response.ok)
            throw new AiAskError(`sunamo.cz AI: HTTP ${response.status}: ${property(body, "error") ?? property(body, "message") ?? raw.slice(0, 300)}`, response.status);
        const text = property(body, "result") ?? (typeof body === "string" ? body : raw);
        if (!text.trim())
            throw new AiAskError("sunamo.cz AI returned an empty answer.", response.status);
        return text;
    }
    finally {
        signal?.removeEventListener("abort", abort);
    }
}
