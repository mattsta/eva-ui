// node cdp.mjs <url> <actions.json | inline JSON> [w] [h]
// env GPU=1 runs Chrome with the GPU and WebGPU enabled (needed for the post layer).
// env CHROME=<path> names the Chrome binary (default: the macOS app path);
// env SCRATCH=<dir> is where the temporary browser profile is created.
// env DPR=2 sets the device scale factor (default 1); screenshots are then in device pixels.
// actions: [["click","sel"],["hover","sel"],["key","ArrowRight"],["wait",200],["eval","js"],["shot","/path.png"],["type","text"],["clickxy",x,y]]
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync, readFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
const [url, actArg, W = "1280", H = "900"] = process.argv.slice(2);
const actions = JSON.parse(existsSync(actArg) ? readFileSync(actArg, "utf8") : actArg);
const profile = mkdtempSync(join(process.env.SCRATCH || tmpdir(), "cdp-"));
const chrome = spawn(process.env.CHROME || "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", ["--headless=new", ...(process.env.GPU ? ["--enable-unsafe-webgpu", "--use-angle=metal", "--enable-features=Vulkan"] : ["--disable-gpu"]), "--hide-scrollbars", "--no-first-run", `--user-data-dir=${profile}`, `--window-size=${W},${H}`, "--remote-debugging-port=0", "about:blank"], { stdio: ["ignore", "ignore", "pipe"] });
const wsUrl = await new Promise((res, rej) => { let buf = ""; chrome.stderr.on("data", (d) => { buf += d; const m = buf.match(/DevTools listening on (ws:\/\/\S+)/); if (m) res(m[1]); }); setTimeout(() => rej(new Error("no devtools")), 15000); });
const port = new URL(wsUrl).port;
const targets = await (await fetch(`http://127.0.0.1:${port}/json`)).json();
const page = targets.find((t) => t.type === "page");
const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((r) => (ws.onopen = r));
let id = 0; const pending = new Map(); const logs = [];
ws.onmessage = (m) => { const d = JSON.parse(m.data); if (d.id && pending.has(d.id)) { pending.get(d.id)(d); pending.delete(d.id); } else if (d.method === "Runtime.consoleAPICalled") logs.push("console." + d.params.type + ": " + d.params.args.map((a) => a.value ?? a.description).join(" ")); else if (d.method === "Runtime.exceptionThrown") logs.push("EXCEPTION: " + (d.params.exceptionDetails.exception?.description || d.params.exceptionDetails.text)); else if (d.method === "Log.entryAdded") logs.push("log." + d.params.entry.level + ": " + d.params.entry.text + " " + (d.params.entry.url || "")); };
const send = (method, params = {}) => new Promise((res) => { const i = ++id; pending.set(i, res); ws.send(JSON.stringify({ id: i, method, params })); });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const ev = async (expression) => { const r = await send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true }); if (r.result?.exceptionDetails) return "ERR " + (r.result.exceptionDetails.exception?.description || r.result.exceptionDetails.text); return r.result?.result?.value; };
await send("Page.enable"); await send("Runtime.enable"); await send("Log.enable");
await send("Emulation.setDeviceMetricsOverride", { width: +W, height: +H, deviceScaleFactor: +(process.env.DPR || 1), mobile: false });
if (process.env.PRELOAD) await send("Page.addScriptToEvaluateOnNewDocument", { source: process.env.PRELOAD });
await send("Page.navigate", { url }); await sleep(1500);
const center = async (sel) => ev(`(()=>{const e=document.querySelector(${JSON.stringify(sel)}); if(!e) return null; e.scrollIntoView({block:"nearest"}); const r=e.getBoundingClientRect(); return [r.left+r.width/2, r.top+r.height/2];})()`);
const KEYS = { Enter: [13, "\r"], Escape: [27], Tab: [9], ArrowRight: [39], ArrowLeft: [37], ArrowDown: [40], ArrowUp: [38], Home: [36], End: [35], " ": [32, " "] };
for (const [op, a, b] of actions) {
  if (op === "click" || op === "hover") { const c = await center(a); if (!c) { console.log(`${op}: no element ${a}`); continue; } await send("Input.dispatchMouseEvent", { type: "mouseMoved", x: c[0], y: c[1] }); if (op === "click") { await send("Input.dispatchMouseEvent", { type: "mousePressed", x: c[0], y: c[1], button: "left", clickCount: 1 }); await send("Input.dispatchMouseEvent", { type: "mouseReleased", x: c[0], y: c[1], button: "left", clickCount: 1 }); } }
  else if (op === "clickxy" || op === "movexy") { await send("Input.dispatchMouseEvent", { type: "mouseMoved", x: a, y: b }); if (op === "clickxy") { await send("Input.dispatchMouseEvent", { type: "mousePressed", x: a, y: b, button: "left", clickCount: 1 }); await send("Input.dispatchMouseEvent", { type: "mouseReleased", x: a, y: b, button: "left", clickCount: 1 }); } }
  else if (op === "key") { const [code, text] = KEYS[a] || [a.toUpperCase().charCodeAt(0), a]; const base = { key: a, code: a.length === 1 ? (a === " " ? "Space" : "Key" + a.toUpperCase()) : a, windowsVirtualKeyCode: code, nativeVirtualKeyCode: code, modifiers: b || 0 }; await send("Input.dispatchKeyEvent", { type: text ? "keyDown" : "rawKeyDown", ...base, ...(text ? { text } : {}) }); await send("Input.dispatchKeyEvent", { type: "keyUp", ...base }); }
  else if (op === "wait") await sleep(a);
  else if (op === "eval") console.log("eval:", JSON.stringify(await ev(a)));
  else if (op === "shot") { const r = await send("Page.captureScreenshot", { format: "png" }); writeFileSync(a, Buffer.from(r.result.data, "base64")); console.log("shot:", a); }
  await sleep(120);
}
console.log(logs.length ? "LOGS:\n" + logs.join("\n") : "LOGS: none");
ws.close(); chrome.kill(); await sleep(300); try { rmSync(profile, { recursive: true, force: true }); } catch {}
process.exit(0);
