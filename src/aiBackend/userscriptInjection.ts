// Runs a Tampermonkey userscript in the internal browser, which has no extensions: the script runs in its own world
// with small GM_* replacements, and its requests are made by the app (only to the hosts the app allows).

import type { InternalPage } from "./internalBrowser";

const WORLD = "sunamoUserscript";
const BINDING = "__sgRequest";

export interface UserscriptOptions {
  source: string;
  /** Which request addresses the script may reach through the app. */
  allowRequest: (url: string) => boolean;
  log?: (message: string) => void;
}

/** Turns an `@match` pattern of a userscript header into a regular expression. */
export function matchPattern(pattern: string): RegExp {
  const m = /^(\*|https?):\/\/([^/]+)(\/.*)$/.exec(pattern);
  if (!m) return /^$/;
  const escape = (s: string) => s.replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*");
  const [, scheme, host, rest] = m;
  const [name, port] = host.split(":");
  const hostRe = name.startsWith("*.") ? `([^/]+\\.)?${escape(name.slice(2))}` : escape(name);
  return new RegExp(`^${scheme === "*" ? "https?" : scheme}://${hostRe}${port === undefined ? "(:\\d+)?" : `:${port === "*" ? "\\d+" : port}`}${escape(rest)}$`);
}

/** The script wrapped with the GM replacements; it starts only on the pages of its `@match` lines, after the document is ready. */
export function wrapUserscript(source: string): string {
  const header = source.slice(0, source.indexOf("==/UserScript=="));
  const patterns = [...header.matchAll(/@match\s+(\S+)/g)].map((m) => matchPattern(m[1]).source);
  const version = /@version\s+(\S+)/.exec(header)?.[1] ?? "?";
  return `(() => {
  if (window.__sgScript || !${JSON.stringify(patterns)}.some((p) => new RegExp(p).test(location.href.split('#')[0]))) return;
  window.__sgScript = true;
  const pending = new Map();
  let seq = 0;
  window.__sgResponse = (id, r) => {
    const o = pending.get(id);
    if (!o) return;
    pending.delete(id);
    if (r.error) return o.onerror?.({ error: r.error });
    const bytes = Uint8Array.from(atob(r.body), (c) => c.charCodeAt(0));
    const responseText = new TextDecoder().decode(bytes);
    o.onload?.({ status: r.status, responseText, response: o.responseType === 'arraybuffer' ? bytes.buffer : responseText, finalUrl: r.finalUrl });
  };
  const GM_xmlhttpRequest = (o) => {
    const id = ++seq;
    pending.set(id, o);
    window.${BINDING}(JSON.stringify({ id, method: o.method || 'GET', url: o.url, headers: o.headers || {}, data: o.data ?? null, timeout: o.timeout || 30000 }));
  };
  const GM = { xmlHttpRequest: GM_xmlhttpRequest };
  const GM_info = { script: { version: ${JSON.stringify(version)} } };
  const GM_getValue = (key, fallback) => { const v = localStorage.getItem('gm:' + key); return v === null ? fallback : JSON.parse(v); };
  const GM_setValue = (key, value) => localStorage.setItem('gm:' + key, JSON.stringify(value));
  const run = () => {
${source}
  };
  if (document.readyState === 'complete') run(); else window.addEventListener('load', run, { once: true });
})()`;
}

/** Installs the userscript into a tab; call before the first navigation of the tab. */
export async function injectUserscript(page: InternalPage, { source, allowRequest, log = () => {} }: UserscriptOptions): Promise<void> {
  await page.send("Runtime.addBinding", { name: BINDING, executionContextName: WORLD });
  page.on("Runtime.bindingCalled", (p) => {
    if (p.name !== BINDING) return;
    const respond = async () => {
      const request = JSON.parse(p.payload);
      let answer: object;
      try {
        if (!allowRequest(request.url)) throw new Error(`address not allowed: ${request.url}`);
        const r = await fetch(request.url, { method: request.method, headers: request.headers, body: request.data ?? undefined, signal: AbortSignal.timeout(request.timeout) });
        answer = { status: r.status, finalUrl: r.url, body: Buffer.from(await r.arrayBuffer()).toString("base64") };
      } catch (e) {
        answer = { error: (e as Error).message };
      }
      await page.send("Runtime.evaluate", { contextId: p.executionContextId, expression: `window.__sgResponse(${Number(request.id)}, ${JSON.stringify(answer)})` });
    };
    // A page that navigated away meanwhile has no one to answer to.
    respond().catch((e) => log(`userscript request failed: ${(e as Error).message}`));
  });
  await page.send("Page.addScriptToEvaluateOnNewDocument", { source: wrapUserscript(source), worldName: WORLD });
}
