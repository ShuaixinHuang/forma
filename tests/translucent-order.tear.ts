import { choice, expect, host, test } from "@anomaly/tear/mbt";
import { loadSculta, type ScultaSession } from "../lib/index.mjs";
import { pixels } from "./preview-png";

type Action = { op: "panels"; angle: number; offset: number };

const preview = host<ScultaSession, Action, boolean>({
  async open() { return (await loadSculta()).createSession(); },
  act(s, { angle, offset }) {
    const panel = `box(1,0.1,1) | rot(${angle},0,0)`;
    s.eval(`
      a = ${panel} | mat("red", color=(1,0,0), alpha=0.55)
      b = ${panel} | move(0.5,${offset},0) | mat("blue", color=(0,0,1), alpha=0.55)
    `, { strict: true });
    const at = pixels(s.exportScenePngBytes(256, "front"));
    // Stay inside the shared front faces. Either color can win a tie, but
    // the dominant color must never switch at an internal triangle edge.
    const samples = [90, 115, 140, 165, 185].map(y => at(128, y));
    const balance = samples.map(rgb => (rgb >> 16) - (rgb & 255));
    const red = balance.every(d => d > 10);
    const blue = balance.every(d => d < -10);
    return offset === 0 ? red || blue : offset > 0 ? red : blue;
  },
  close: s => s.free(),
});

export default test<Action, undefined, { preview: typeof preview }>({
  id: "translucent-order",
  hosts: { preview },
  maxSteps: 1,
  choices: () => [-25, 0, 25].flatMap(angle =>
    [-0.15, 0, 0.15].map(offset => choice<Action>({ op: "panels", angle, offset }))),
  act(w, a) { w.hosts.preview.send(a); },
  reply(_w, { action }, ok) {
    expect(ok, action.offset === 0 ? "uniform-overlap" : "nearer-panel-on-top").toEqual(true);
  },
});
