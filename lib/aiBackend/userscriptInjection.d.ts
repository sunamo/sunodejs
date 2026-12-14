import type { InternalPage } from "./internalBrowser";
export interface UserscriptOptions {
    source: string;
    /** Which request addresses the script may reach through the app. */
    allowRequest: (url: string) => boolean;
    log?: (message: string) => void;
}
/** Turns an `@match` pattern of a userscript header into a regular expression. */
export declare function matchPattern(pattern: string): RegExp;
/** The script wrapped with the GM replacements; it starts only on the pages of its `@match` lines, after the document is ready. */
export declare function wrapUserscript(source: string): string;
/** Installs the userscript into a tab; call before the first navigation of the tab. */
export declare function injectUserscript(page: InternalPage, { source, allowRequest, log }: UserscriptOptions): Promise<void>;
