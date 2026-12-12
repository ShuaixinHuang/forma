import assert from "node:assert/strict";
import { copyFile, cp, mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

const root = await mkdtemp(join(tmpdir(), "sculta-loader-retry-"));
try {
  await cp(new URL("../lib/", import.meta.url), join(root, "lib"), { recursive: true });
  const { loadSculta } = await import(pathToFileURL(join(root, "lib", "index.mjs")));
  await assert.rejects(loadSculta(), { code: "ENOENT" });
  await mkdir(join(root, "wasm"));
  await copyFile(new URL("../wasm/sculta.wasm", import.meta.url), join(root, "wasm", "sculta.wasm"));
  const [first, second] = await Promise.all([loadSculta(), loadSculta()]);
  assert.equal(first, second);
  assert.match(first.spec(), /Sculta-Pipe/);

  const path = join(root, "engine #1.wasm");
  await copyFile(join(root, "wasm", "sculta.wasm"), path);
  const url = pathToFileURL(path);
  for (const source of [path, url, url.href]) {
    const engine = await loadSculta(source);
    assert.equal(engine.spec(), first.spec());
  }
} finally {
  await rm(root, { recursive: true, force: true });
}
