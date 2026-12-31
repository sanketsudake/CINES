import { test, expect } from "@playwright/test";
import { readFileSync, writeFileSync } from "node:fs";
import {
  browserDefines,
  deploymentStream,
  hosting,
  parseHosting,
  renderHeaders,
} from "../hosting.mjs";

const example = {
  zone: "example.test",
  playLabel: "chess",
  metricsLabel: "counts",
  playWorker: "club-test",
  metricsWorker: "stats-test",
};

test("custom hosts are shared by the apps and both security policies", () => {
  const custom = parseHosting(example);
  expect(custom.play.worker).toBe("club-test");
  expect(custom.metrics.worker).toBe("stats-test");
  expect(browserDefines(custom)).toEqual({
    CINES_SITE: '"https://chess.example.test"',
    CINES_METRICS: '"https://counts.example.test"',
    CINES_ZONE: '"example.test"',
  });
  const board = readFileSync("public/_headers", "utf8");
  const frame = readFileSync("insights/_headers", "utf8");
  expect(renderHeaders(board, custom)).toContain("wss://chess.example.test");
  expect(renderHeaders(board, custom)).toContain("https://counts.example.test");
  expect(renderHeaders(frame, custom)).toContain(
    "frame-ancestors https://chess.example.test;",
  );
  for (const [path, template] of [
    ["dist", board],
    ["dist-metrics", frame],
  ]) {
    const headers = readFileSync(path + "/_headers", "utf8");
    expect(headers).toBe(renderHeaders(template, hosting));
    expect(headers).not.toContain("{{");
  }
});

test("invalid names and overlapping deployments fail before publication", () => {
  for (const override of [
    { zone: "example" },
    { zone: "example..test" },
    { zone: "example.test\n" },
    { zone: "127.0.0.1" },
    { zone: Array(5).fill("a".repeat(60)).join(".") },
    { playLabel: "my.club" },
    { playLabel: "X" },
    { metricsLabel: "*" },
    { metricsLabel: "chess" },
    { playWorker: "--help" },
    { metricsWorker: "club-test" },
    { metricsWorker: "a".repeat(64) },
  ])
    expect(() => parseHosting({ ...example, ...override })).toThrow();
});

test("analytics defaults off and local settings apply to one host only", ({}, info) => {
  const path = info.outputPath("deployment-settings.txt");
  const host = "chess.example.test";
  expect(deploymentStream(host, {}, path)).toBe("");
  writeFileSync(
    path,
    "CINES_GA_HOST=" + host + "\nCINES_GA_STREAM=G-TEST000000\n",
  );
  expect(deploymentStream(host, {}, path)).toBe("G-TEST000000");
  expect(deploymentStream("another.example.test", {}, path)).toBe("");
  expect(deploymentStream(host, { CINES_GA_STREAM: "" }, path)).toBe("");
  expect(
    deploymentStream(host, { CINES_GA_STREAM: "G-TEST111111" }, path),
  ).toBe("G-TEST111111");
  expect(() =>
    deploymentStream(host, { CINES_GA_STREAM: "invalid" }, path),
  ).toThrow();
});
