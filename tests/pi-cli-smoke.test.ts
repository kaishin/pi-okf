import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawn } from "node:child_process";
import test from "node:test";

test("Pi RPC harness loads the package and runs /okf-init without a model", async (t) => {
  const outputDirectory = await mkdtemp(join(tmpdir(), "pi-okf-rpc-"));
  t.after(() => rm(outputDirectory, { recursive: true, force: true }));

  const result = await new Promise<{ records: any[]; stderr: string }>((resolveResult, reject) => {
    const child = spawn("pi", ["-e", ".", "--mode", "rpc", "--no-session"], {
      cwd: process.cwd(),
      stdio: ["pipe", "pipe", "pipe"],
    });
    const records: any[] = [];
    let pending = "";
    let stderr = "";
    let sentInit = false;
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
    child.stderr.on("data", (chunk) => { stderr += chunk; });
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

      if (!sentInit && records.some((record) => record.id === "commands")) {
        sentInit = true;
        child.stdin.write(`${JSON.stringify({ id: "init", type: "prompt", message: `/okf-init ${join(outputDirectory, "bundle")}` })}\n`);
      }
      if (records.some((record) => record.id === "init")) finish();
    });
    child.stdin.write(`${JSON.stringify({ id: "commands", type: "get_commands" })}\n`);
  });

  assert.equal(result.stderr, "");
  const commands = result.records.find((record) => record.id === "commands")?.data?.commands ?? [];
  const names = commands.map((command: { name: string }) => command.name);
  for (const name of ["okf-init", "okf-inspect", "okf-validate", "okf-diff", "skill:okf"]) assert.ok(names.includes(name), `missing ${name}`);
  assert.equal(result.records.find((record) => record.id === "init")?.success, true);
});
