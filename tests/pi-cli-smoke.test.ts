import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawn } from "node:child_process";
import test from "node:test";

test("Pi RPC harness loads the package and runs /okf-inspect without a model", async (t) => {
  const outputDirectory = await mkdtemp(join(tmpdir(), "pi-okf-rpc-"));
  t.after(() => rm(outputDirectory, { recursive: true, force: true }));

  const result = await new Promise<{ records: any[]; stderr: string }>((resolveResult, reject) => {
    const child = spawn("pi", ["-ne", "-e", ".", "--mode", "rpc", "--no-session"], {
      cwd: process.cwd(),
      stdio: ["pipe", "pipe", "pipe"],
      env: { ...process.env, PI_PACKAGE_DIR: "" },
    });
    const records: any[] = [];
    let pending = "";
    let stderr = "";
    let sentInspect = false;
    const timeout = setTimeout(() => {
      child.kill("SIGTERM");
      reject(new Error(`Timed out waiting for Pi RPC responses. stderr: ${stderr}`));
    }, 15_000);

    const finish = () => {
      clearTimeout(timeout);
      child.kill("SIGTERM");
      resolveResult({ records, stderr });
    };

    child.stdout.setEncoding("utf8");
    child.stderr.setEncoding("utf8");
    child.stderr.on("data", (chunk) => {
      stderr += chunk;
    });
    child.on("error", (error) => {
      clearTimeout(timeout);
      reject(error);
    });
    child.stdout.on("data", (chunk) => {
      pending += chunk;
      let newline;
      while ((newline = pending.indexOf("\n")) >= 0) {
        const line = pending.slice(0, newline);
        pending = pending.slice(newline + 1);
        if (!line) continue;
        records.push(JSON.parse(line));
      }

      if (!sentInspect && records.some((record) => record.id === "commands")) {
        sentInspect = true;
        child.stdin.write(
          `${JSON.stringify({ id: "inspect", type: "prompt", message: `/okf-inspect ${outputDirectory}` })}\n`,
        );
      }
      if (records.some((record) => record.id === "inspect")) finish();
    });
    child.stdin.write(`${JSON.stringify({ id: "commands", type: "get_commands" })}\n`);
  });

  assert.doesNotMatch(result.stderr, /^Error:/m);
  const commands = (result.records.find((record) => record.id === "commands")?.data?.commands ?? []) as Array<{
    name: string;
    source: string;
  }>;
  const names = commands.map((command) => command.name);
  const commandsByName = new Map(commands.map((command) => [command.name, command] as const));
  for (const name of ["okf-init", "okf-update", "okf-validate", "okf-compact", "okf-inspect", "skill:okf"]) {
    assert.ok(names.includes(name), `missing ${name}`);
  }
  for (const name of ["okf-init", "okf-update", "okf-compact"]) {
    assert.equal(commandsByName.get(name)?.source, "prompt", `${name} should be a prompt-backed alias`);
  }
  assert.equal(commandsByName.get("okf-validate")?.source, "extension");
  assert.equal(commandsByName.get("okf-inspect")?.source, "extension");
  assert.equal(commandsByName.get("skill:okf")?.source, "skill");
  assert.ok(!names.includes("okf-capture"), "okf-capture slash command should be removed");
  assert.ok(!names.includes("okf-diff"), "okf-diff slash command should be removed");
  assert.equal(result.records.find((record) => record.id === "inspect")?.success, true);
});
