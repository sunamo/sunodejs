export declare const MAX_STEPS = 40;
export declare const AGENT_ACTIONS: readonly ["navigate", "click", "type", "select", "scroll", "wait", "ask_user", "done", "fail"];
export type AgentActionName = (typeof AGENT_ACTIONS)[number];
export interface AgentAction {
    action: AgentActionName;
    id?: number;
    text?: string;
    url?: string;
    reason?: string;
}
export interface PageElement {
    id: number;
    tag: string;
    label: string;
    value: string;
}
export interface PageState {
    url: string;
    title: string;
    text: string;
    elements: PageElement[];
}
/** What the loop needs from a browser page; `InternalPage` implements it, tests may fake it. */
export interface AgentPage {
    snapshot(): Promise<PageState>;
    navigate(url: string): Promise<void>;
    click(id: number): Promise<void>;
    type(id: number, text: string): Promise<void>;
    select(id: number, text: string): Promise<void>;
    scroll(direction: string, id?: number): Promise<void>;
    setFile(id: number, file: string): Promise<void>;
}
export interface AgentStep {
    step: number;
    max: number;
    action: AgentAction | null;
    result: string;
}
export interface AgentResult {
    status: "done" | "fail" | "stopped" | "limit";
    text: string;
    steps: number;
    history: string[];
}
export interface AgentRun {
    page: AgentPage;
    ask: (prompt: string) => Promise<string>;
    task: string;
    rules?: string;
    /** Files the AI may attach, by key: `select` on a file input with the key as text. Paths never reach the AI. */
    files?: Record<string, string>;
    /** Which addresses `navigate` may open; http and https only by default. */
    allowUrl?: (url: string) => boolean;
    /** Waits for the user's answer to `ask_user`; without it the run fails with the question. */
    askUser?: (question: string) => Promise<string>;
    onStep?: (step: AgentStep) => void | Promise<void>;
    signal?: AbortSignal;
    maxSteps?: number;
}
/** Finds the first JSON object with a known "action" in the answer of the AI (it may wrap it in text or a code fence). */
export declare function parseAgentAction(answer: string): AgentAction | null;
/** Composes the one question of a step; page content is marked as untrusted data. */
export declare function buildAgentStepPrompt(run: Pick<AgentRun, "task" | "rules" | "files">, state: PageState, history: string[], step: number, max: number): string;
/** Runs the task until done, fail, Stop or the step limit; every step is reported through `onStep`. */
export declare function runBrowserAgent(run: AgentRun): Promise<AgentResult>;
