// 开发调试辅助：在运行中的 WebView2 页面里执行一段 JS 表达式
// 用法: node tools/cdp-eval.mjs "<js expression>"
const expr = process.argv[2];
const list = await (await fetch("http://127.0.0.1:9222/json")).json();
const page = list.find((t) => t.type === "page" && t.url.startsWith("http://localhost:1420"));
if (!page) {
  console.error("no page target");
  process.exit(1);
}
const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((res, rej) => {
  ws.onopen = res;
  ws.onerror = rej;
});
const result = await new Promise((res, rej) => {
  ws.onmessage = (ev) => {
    const msg = JSON.parse(ev.data);
    if (msg.id === 1) {
      if (msg.result?.exceptionDetails) {
        rej(new Error(msg.result.exceptionDetails.exception?.description || msg.result.exceptionDetails.text));
      } else res(msg.result?.result?.value);
    }
  };
  ws.send(
    JSON.stringify({
      id: 1,
      method: "Runtime.evaluate",
      params: { expression: expr, awaitPromise: true, returnByValue: true },
    }),
  );
});
if (typeof result === "string") console.log(result);
else console.log(JSON.stringify(result, null, 2));
ws.close();
