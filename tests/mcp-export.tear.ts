import { spawn } from "node:child_process";
import { once } from "node:events";
import { existsSync, mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { choice, expect, host, test } from "@anomaly/tear/mbt";

type Action = { op: "view" | "size" | "batch" };

async function open() {
  const dir = mkdtempSync(join(tmpdir(), "sculta-mcp-tear-"));
  // Set SCULTA_TEST_MCP to a built native binary to replay the same model there.
  const native = process.env.SCULTA_TEST_MCP;
  const cli = fileURLToPath(new URL("../bin/sculta-mcp.mjs", import.meta.url));
  const child = native ? spawn(native) : spawn("node", [cli]);
  const closed = once(child, "close");
  let stderr = "";
  child.stderr.on("data", data => { stderr += data; });
  const lines = createInterface({ input: child.stdout })[Symbol.asyncIterator]();
  let id = 0;
  async function call(name: string, args = {}) {
    const params = { name, arguments: args };
    child.stdin.write(JSON.stringify({ jsonrpc: "2.0", id: ++id, method: "tools/call", params }) + "\n");
    const line = await lines.next();
    if (line.done) throw new Error("MCP server closed before replying " + stderr);
    const { result } = JSON.parse(line.value);
    return { failed: result.isError, text: result.content[0].text as string };
  }
  async function close() {
    try {
      child.stdin.end();
      await closed;
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }
  try {
    await call("eval", { code: "base = box(1,1,1)" });
    return { dir, call, close };
  } catch (err) {
    await close();
    throw err;
  }
}

const server = host<Awaited<ReturnType<typeof open>>, Action, boolean>({
  open,
  async act({ dir, call }, { op }) {
    const first = join(dir, op + ".glb");
    if (op === "batch") {
      const blocked = join(dir, "blocked.stl");
      const last = join(dir, "last.obj");
      mkdirSync(blocked, { recursive: true });
      const { failed, text } = await call("export", { paths: [first, blocked, last] });
      return failed && existsSync(first) && !existsSync(last)
        && text.includes(`OK exported '${first}'`) && text.includes(`ERR: export '${blocked}'`);
    }
    const png = join(dir, "preview.png");
    const options = op === "view" ? { view: "sideways" } : { size: 2 ** 32 + 128 };
    const { failed } = await call("eval", { code: "extra = box(2,2,2)", out: [first, png], ...options });
    const { text } = await call("inspect");
    return failed && !existsSync(first) && !existsSync(png) && text.includes("base:") && !text.includes("extra:");
  },
  close: app => app.close(),
});

export default test<Action, undefined, { server: typeof server }>({
  id: "mcp-export",
  hosts: { server },
  maxSteps: 3,
  choices: () => (["view", "size", "batch"] as const).map(op => choice<Action>({ op })),
  act(w, a) { w.hosts.server.send(a); },
  reply(_w, { action }, ok) {
    expect(ok, action.op === "batch" ? "keep-export-receipts" : "validate-before-edit").toEqual(true);
  },
});
