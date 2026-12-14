"use strict";
// The internal browser of apps with a web UI: a headless Chromium with a lasting profile, driven over CDP.
// The app shows its picture in a panel and forwards the clicks and keys of the user (logins), the agent drives the same tabs.
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.InternalBrowser = exports.InternalPage = void 0;
const child_process_1 = require("child_process");
const fs_1 = __importDefault(require("fs"));
const path_1 = __importDefault(require("path"));
const aiProviders_1 = require("./aiProviders");
const pageScripts_1 = require("./pageScripts");
const CALL_TIMEOUT_MS = 30000;
const LOAD_TIMEOUT_MS = 30000;
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
/** One WebSocket to the browser; commands of the tabs go through it with their session id. */
class CdpConnection {
    constructor(ws) {
        this.ws = ws;
        this.nextId = 1;
        this.pending = new Map();
        this.listeners = new Set();
        this.closed = false;
        ws.onmessage = (ev) => {
            const msg = JSON.parse(String(ev.data));
            const waiter = msg.id && this.pending.get(msg.id);
            if (waiter) {
                this.pending.delete(msg.id);
                clearTimeout(waiter.timer);
                if (msg.error)
                    waiter.reject(new Error(msg.error.message));
                else
                    waiter.resolve(msg.result);
            }
            else if (msg.method) {
                for (const listener of this.listeners)
                    listener(msg.sessionId, msg.method, msg.params);
            }
        };
        ws.onclose = () => {
            this.closed = true;
            for (const waiter of this.pending.values()) {
                clearTimeout(waiter.timer);
                waiter.reject(new Error("The internal browser has closed."));
            }
            this.pending.clear();
        };
    }
    static open(url) {
        const ws = new WebSocket(url);
        return new Promise((resolve, reject) => {
            ws.onopen = () => resolve(new CdpConnection(ws));
            ws.onerror = () => reject(new Error("Cannot connect to the internal browser."));
        });
    }
    send(method, params = {}, sessionId) {
        if (this.closed)
            return Promise.reject(new Error("The internal browser has closed."));
        const id = this.nextId++;
        return new Promise((resolve, reject) => {
            const timer = setTimeout(() => {
                this.pending.delete(id);
                reject(new Error(`The internal browser did not answer ${method}.`));
            }, CALL_TIMEOUT_MS);
            this.pending.set(id, { resolve, reject, timer });
            this.ws.send(JSON.stringify({ id, method, params, sessionId }));
        });
    }
    on(sessionId, method, listener) {
        const wrapped = (s, m, params) => {
            if (s === sessionId && m === method)
                listener(params);
        };
        this.listeners.add(wrapped);
        return () => this.listeners.delete(wrapped);
    }
    close() {
        this.ws.close();
    }
}
const KEY_CODES = { Enter: 13, Tab: 9, Backspace: 8, Delete: 46, Escape: 27, ArrowLeft: 37, ArrowUp: 38, ArrowRight: 39, ArrowDown: 40, Home: 36, End: 35, PageUp: 33, PageDown: 34 };
/** A browser left running by a killed app would block the profile; it is closed first. */
async function closeLeftover(portFile, log) {
    if (!fs_1.default.existsSync(portFile))
        return;
    const [port, wsPath] = (await fs_1.default.promises.readFile(portFile, "utf8")).trim().split(/\r?\n/);
    let cdp;
    try {
        cdp = await CdpConnection.open(`ws://127.0.0.1:${port}${wsPath}`);
    }
    catch {
        return; // the file is only a remnant, nothing listens there
    }
    log("closing the internal browser left over from an earlier run");
    await cdp.send("Browser.close").catch((e) => log(`leftover browser: ${e.message}`));
    cdp.close();
    await releaseProfile(path_1.default.dirname(portFile));
    await sleep(500);
}
function isAlive(pid) {
    if (!pid)
        return false;
    try {
        process.kill(pid, 0);
        return true;
    }
    catch {
        return false; // the probe throws exactly when the process is gone
    }
}
/** Waits until Chromium lets go of the profile (its "lockfile" can be removed). */
async function releaseProfile(profileDir) {
    for (let i = 0; i < 50; i++) {
        try {
            await fs_1.default.promises.rm(path_1.default.join(profileDir, "lockfile"), { force: true });
            return;
        }
        catch {
            await sleep(100); // still held by an ending process
        }
    }
}
/** One tab of the internal browser. */
class InternalPage {
    constructor(cdp, id, sessionId) {
        this.cdp = cdp;
        this.id = id;
        this.sessionId = sessionId;
        this.closed = false;
        this.guardScript = null;
        /** With `false` the app refuses clicks that would send a form; see `setGuard`. */
        this.allowSubmit = true;
        this.size = "";
    }
    send(method, params = {}) {
        return this.cdp.send(method, params, this.sessionId);
    }
    on(method, listener) {
        return this.cdp.on(this.sessionId, method, listener);
    }
    /** Evaluates an expression and returns its value; an exception of the page is thrown. */
    async evaluate(expression) {
        const r = await this.send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true });
        if (r.exceptionDetails)
            throw new Error(`Page script failed: ${r.exceptionDetails.exception?.description ?? r.exceptionDetails.text}`);
        return r.result.value;
    }
    /** Waits until the document has finished loading (or the timeout passes). */
    async settle(timeoutMs = LOAD_TIMEOUT_MS) {
        const deadline = Date.now() + timeoutMs;
        while (Date.now() < deadline && !this.closed) {
            try {
                if ((await this.evaluate("document.readyState")) === "complete")
                    return;
            }
            catch (e) {
                // During a navigation the old execution context disappears; the next round sees the new one.
                if (this.cdp.closed)
                    throw e;
            }
            await sleep(150);
        }
    }
    async navigate(url) {
        const r = await this.send("Page.navigate", { url });
        if (r.errorText)
            throw new Error(`Cannot open ${url}: ${r.errorText}`);
        await sleep(200);
        await this.settle();
    }
    async info() {
        return this.evaluate("({ url: location.href, title: document.title })");
    }
    async snapshot() {
        await this.settle(10000);
        return this.evaluate(pageScripts_1.SNAPSHOT_SCRIPT);
    }
    async act(call) {
        const problem = await this.evaluate(`${pageScripts_1.ELEMENT_ACTIONS}.${call}`);
        if (problem)
            throw new Error(problem);
        await sleep(400);
        await this.settle(10000);
    }
    click(id) {
        return this.act(`click(${Number(id)}, ${this.allowSubmit})`);
    }
    type(id, text) {
        return this.act(`type(${Number(id)}, ${JSON.stringify(text)})`);
    }
    select(id, text) {
        return this.act(`select(${Number(id)}, ${JSON.stringify(text)})`);
    }
    scroll(direction, id) {
        return this.act(`scroll(${JSON.stringify(direction)}, ${Number(id) || 0})`);
    }
    async setFile(id, file) {
        const r = await this.send("Runtime.evaluate", { expression: `window.__sgElements?.[${Number(id) - 1}]` });
        if (!r.result.objectId)
            throw new Error("the element is gone");
        await this.send("DOM.setFileInputFiles", { files: [path_1.default.resolve(file)], objectId: r.result.objectId });
        await sleep(400);
    }
    /** `true` = nothing may be sent: submitting is blocked inside the page and sending clicks are refused. */
    async setGuard(on) {
        this.allowSubmit = !on;
        if (on) {
            if (!this.guardScript)
                this.guardScript = (await this.send("Page.addScriptToEvaluateOnNewDocument", { source: pageScripts_1.GUARD_SCRIPT, runImmediately: true })).identifier;
            await this.evaluate(pageScripts_1.GUARD_SCRIPT);
        }
        else {
            if (this.guardScript)
                await this.send("Page.removeScriptToEvaluateOnNewDocument", { identifier: this.guardScript });
            this.guardScript = null;
            await this.evaluate(pageScripts_1.GUARD_OFF_SCRIPT);
        }
    }
    /** JPEG of the visible part of the page, base64. */
    async screenshot() {
        return (await this.send("Page.captureScreenshot", { format: "jpeg", quality: 60 })).data;
    }
    /** Size of the viewport, so the picture fits the panel (phone as well as desktop). */
    async resize(width, height) {
        const clamp = (v, min, max) => Math.round(Math.min(Math.max(v || min, min), max));
        const size = { width: clamp(width, 320, 1600), height: clamp(height, 300, 1200) };
        if (this.size === `${size.width}x${size.height}`)
            return;
        await this.send("Emulation.setDeviceMetricsOverride", { ...size, deviceScaleFactor: 1, mobile: false });
        // A picture taken before the repaint shows the old content tiled.
        await this.evaluate("new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))");
        this.size = `${size.width}x${size.height}`;
    }
    /** A click, scroll or key of the user in the panel. */
    async userInput(input) {
        const x = Number(input.x) || 0;
        const y = Number(input.y) || 0;
        if (input.type === "click") {
            for (const type of ["mousePressed", "mouseReleased"])
                await this.send("Input.dispatchMouseEvent", { type, x, y, button: "left", clickCount: 1 });
        }
        else if (input.type === "wheel") {
            await this.send("Input.dispatchMouseEvent", { type: "mouseWheel", x, y, deltaX: 0, deltaY: Number(input.deltaY) || 0 });
        }
        else if (input.type === "text") {
            await this.send("Input.insertText", { text: String(input.text ?? "") });
        }
        else if (input.type === "key") {
            const key = String(input.key);
            const code = KEY_CODES[key];
            if (!code)
                return;
            const base = { key, code: key, windowsVirtualKeyCode: code, nativeVirtualKeyCode: code };
            await this.send("Input.dispatchKeyEvent", { type: "keyDown", ...base, ...(key === "Enter" ? { text: "\r" } : {}) });
            await this.send("Input.dispatchKeyEvent", { type: "keyUp", ...base });
        }
        else if (input.type === "back") {
            await this.evaluate("history.back()");
        }
        else if (input.type === "reload") {
            await this.send("Page.reload");
        }
    }
    async close() {
        if (this.closed)
            return;
        this.closed = true;
        if (!this.cdp.closed)
            await this.cdp.send("Target.closeTarget", { targetId: this.id });
    }
}
exports.InternalPage = InternalPage;
class InternalBrowser {
    constructor(cdp, pid, profileDir, log) {
        this.cdp = cdp;
        this.pid = pid;
        this.profileDir = profileDir;
        this.log = log;
        this.pages = [];
    }
    get closed() {
        return this.cdp.closed;
    }
    static async launch({ executable, profileDir, log = () => { } }) {
        await fs_1.default.promises.mkdir(profileDir, { recursive: true });
        const portFile = path_1.default.join(profileDir, "DevToolsActivePort");
        await closeLeftover(portFile, log);
        await fs_1.default.promises.rm(portFile, { force: true });
        const args = ["--headless=new", "--remote-debugging-port=0", `--user-data-dir=${profileDir}`, "--no-first-run", "--no-default-browser-check", "--hide-crash-restore-bubble", "--window-size=1280,900", "about:blank"];
        const child = (0, child_process_1.spawn)(executable, args, { stdio: "ignore", windowsHide: true });
        let exited = false;
        // Exit code 0 is no failure: an elevated start makes Chromium start itself again without elevation and leave.
        child.on("exit", (code) => {
            if (code === 0)
                return;
            exited = true;
            log(`internal browser exited with code ${code}`);
        });
        child.on("error", (e) => {
            exited = true;
            log(`internal browser could not start: ${e.message}`);
        });
        for (let i = 0; i < 100 && !exited; i++) {
            await sleep(200);
            let lines;
            try {
                lines = (await fs_1.default.promises.readFile(portFile, "utf8")).trim().split(/\r?\n/);
            }
            catch (e) {
                if (e.code === "ENOENT")
                    continue;
                throw e;
            }
            if (lines.length < 2)
                continue;
            const cdp = await CdpConnection.open(`ws://127.0.0.1:${lines[0]}${lines[1]}`);
            // The real browser process may differ from the started one.
            const { processInfo } = await cdp.send("SystemInfo.getProcessInfo");
            const pid = processInfo.find((p) => p.type === "browser")?.id ?? child.pid;
            log(`internal browser started, pid ${pid}`);
            return new InternalBrowser(cdp, pid, profileDir, log);
        }
        (0, aiProviders_1.killTree)(child.pid);
        throw new Error("The internal browser did not start (is it already running with this profile?).");
    }
    /** Opens a tab in its own window, so every tab keeps being drawn. */
    async newPage(url = "about:blank") {
        const { targetId } = await this.cdp.send("Target.createTarget", { url: "about:blank", newWindow: true });
        const { sessionId } = await this.cdp.send("Target.attachToTarget", { targetId, flatten: true });
        const page = new InternalPage(this.cdp, targetId, sessionId);
        await page.send("Page.enable");
        await page.send("Runtime.enable");
        // A native dialog of a page would freeze it; it is dismissed and logged.
        page.on("Page.javascriptDialogOpening", (p) => {
            this.log(`page dialog dismissed: ${p.message}`);
            page.send("Page.handleJavaScriptDialog", { accept: false }).catch((e) => this.log(`cannot dismiss the dialog: ${e.message}`));
        });
        // Portals refuse "HeadlessChrome".
        const { userAgent } = await this.cdp.send("Browser.getVersion");
        await page.send("Emulation.setUserAgentOverride", { userAgent: userAgent.replace("HeadlessChrome", "Chrome") });
        this.pages.push(page);
        if (url !== "about:blank")
            await page.navigate(url);
        return page;
    }
    async closePage(page) {
        this.pages = this.pages.filter((p) => p !== page);
        await page.close();
    }
    /** Session cookies would be lost with the browser; they get 30 days, so a login is needed only once. */
    async keepSessionCookies() {
        const { cookies } = await this.cdp.send("Storage.getCookies");
        const expires = Math.floor(Date.now() / 1000) + 30 * 24 * 3600;
        const session = cookies.filter((c) => c.session);
        if (!session.length)
            return;
        await this.cdp.send("Storage.setCookies", {
            cookies: session.map(({ name, value, domain, path: cookiePath, secure, httpOnly, sameSite }) => ({ name, value, domain, path: cookiePath, secure, httpOnly, sameSite, expires })),
        });
    }
    /** Closes the browser with all its processes. */
    async close() {
        this.pages = [];
        if (!this.cdp.closed)
            await this.keepSessionCookies().catch((e) => this.log(`cannot keep the cookies: ${e.message}`));
        if (!this.cdp.closed)
            await this.cdp.send("Browser.close").catch((e) => this.log(`Browser.close failed: ${e.message}`));
        // The profile is free only after the process is gone.
        for (let i = 0; i < 50 && isAlive(this.pid); i++)
            await sleep(100);
        if (isAlive(this.pid)) {
            this.log(`internal browser ${this.pid} did not end, killing it`);
            (0, aiProviders_1.killTree)(this.pid);
        }
        await releaseProfile(this.profileDir);
        this.cdp.close();
    }
}
exports.InternalBrowser = InternalBrowser;
