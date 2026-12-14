import type { AgentPage, PageState } from "./agentLoop";
type Listener = (params: any) => void;
/** One WebSocket to the browser; commands of the tabs go through it with their session id. */
declare class CdpConnection {
    private ws;
    private nextId;
    private pending;
    private listeners;
    closed: boolean;
    private constructor();
    static open(url: string): Promise<CdpConnection>;
    send(method: string, params?: object, sessionId?: string): Promise<any>;
    on(sessionId: string, method: string, listener: Listener): () => void;
    close(): void;
}
export interface UserInput {
    type: "click" | "wheel" | "text" | "key" | "back" | "reload";
    x?: number;
    y?: number;
    deltaY?: number;
    text?: string;
    key?: string;
}
/** One tab of the internal browser. */
export declare class InternalPage implements AgentPage {
    private cdp;
    readonly id: string;
    readonly sessionId: string;
    closed: boolean;
    private guardScript;
    /** With `false` the app refuses clicks that would send a form; see `setGuard`. */
    private allowSubmit;
    private size;
    constructor(cdp: CdpConnection, id: string, sessionId: string);
    send(method: string, params?: object): Promise<any>;
    on(method: string, listener: Listener): () => void;
    /** Evaluates an expression and returns its value; an exception of the page is thrown. */
    evaluate<T = unknown>(expression: string): Promise<T>;
    /** Waits until the document has finished loading (or the timeout passes). */
    settle(timeoutMs?: number): Promise<void>;
    navigate(url: string): Promise<void>;
    info(): Promise<{
        url: string;
        title: string;
    }>;
    snapshot(): Promise<PageState>;
    private act;
    click(id: number): Promise<void>;
    type(id: number, text: string): Promise<void>;
    select(id: number, text: string): Promise<void>;
    scroll(direction: string, id?: number): Promise<void>;
    setFile(id: number, file: string): Promise<void>;
    /** `true` = nothing may be sent: submitting is blocked inside the page and sending clicks are refused. */
    setGuard(on: boolean): Promise<void>;
    /** JPEG of the visible part of the page, base64. */
    screenshot(): Promise<string>;
    /** Size of the viewport, so the picture fits the panel (phone as well as desktop). */
    resize(width: number, height: number): Promise<void>;
    /** A click, scroll or key of the user in the panel. */
    userInput(input: UserInput): Promise<void>;
    close(): Promise<void>;
}
export interface InternalBrowserOptions {
    /** chrome.exe or msedge.exe */
    executable: string;
    /** Lasting profile, %LOCALAPPDATA%\_Sunamo\<App>\browser; a login is needed only once. */
    profileDir: string;
    log?: (message: string) => void;
}
export declare class InternalBrowser {
    private cdp;
    private pid;
    private profileDir;
    private log;
    pages: InternalPage[];
    private constructor();
    get closed(): boolean;
    static launch({ executable, profileDir, log }: InternalBrowserOptions): Promise<InternalBrowser>;
    /** Opens a tab in its own window, so every tab keeps being drawn. */
    newPage(url?: string): Promise<InternalPage>;
    closePage(page: InternalPage): Promise<void>;
    /** Session cookies would be lost with the browser; they get 30 days, so a login is needed only once. */
    keepSessionCookies(): Promise<void>;
    /** Closes the browser with all its processes. */
    close(): Promise<void>;
}
export {};
