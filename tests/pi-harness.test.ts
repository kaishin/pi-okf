import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import okfExtension from "../extensions/okf.ts";

type Command = { name: string; handler: (args: string, ctx: any) => Promise<void> };
type Tool = { name: string };
type Hook = { event: string; handler: (event: any, ctx?: any) => any };

function createPiDevHarness(): { pi: ExtensionAPI; commands: Command[]; tools: Tool[]; hooks: Hook[] } {
  const commands: Command[] = [];
  const tools: Tool[] = [];
  const hooks: Hook[] = [];
  const pi = {
    registerCommand(name: string, options: Command) {
      commands.push({ ...options, name });
    },
    registerTool(tool: Tool) {
      tools.push(tool);
    },
    on(event: string, handler: Hook["handler"]) {
      hooks.push({ event, handler });
    },
  } as unknown as ExtensionAPI;
  return { pi, commands, tools, hooks };
}

test("Pi development harness loads the extension's public API and hooks", async (t) => {
  const root = await mkdtemp(join(tmpdir(), "pi-okf-harness-"));
  t.after(() => rm(root, { recursive: true, force: true }));

  const harness = createPiDevHarness();
  okfExtension(harness.pi);

  assert.deepEqual(harness.commands.map((command) => command.name).sort(), ["okf-capture", "okf-compact", "okf-diff", "okf-init", "okf-inspect", "okf-validate"]);
  assert.deepEqual(harness.tools.map((tool) => tool.name).sort(), ["okf_capture", "okf_diff", "okf_init", "okf_inspect", "okf_validate"]);
  assert.deepEqual(harness.hooks.map((hook) => hook.event).sort(), ["before_agent_start", "session_start"]);

  const notices: Array<{ message: string; level: string }> = [];
  const init = harness.commands.find((command) => command.name === "okf-init");
  assert.ok(init);
  await init.handler("knowledge", {
    cwd: root,
    ui: { notify: (message: string, level: string) => notices.push({ message, level }) },
  });
  assert.match(notices[0]?.message ?? "", /Initialized/);

  const sent: string[] = [];
  const compact = harness.commands.find((command) => command.name === "okf-compact");
  assert.ok(compact);
  await compact.handler("aggressive drop everything before June", { sendUserMessage: async (text: string) => void sent.push(text) });
  assert.match(sent[0] ?? "", /`aggressive` aggressiveness level/);
  assert.match(sent[0] ?? "", /Additional focus or guidance: drop everything before June/);
  await compact.handler("", { sendUserMessage: async (text: string) => void sent.push(text) });
  assert.match(sent[1] ?? "", /`balanced` aggressiveness level/);

  const beforeAgentStart = harness.hooks.find((hook) => hook.event === "before_agent_start");
  assert.ok(beforeAgentStart);
  const guidance = beforeAgentStart.handler({ prompt: "Create an OKF bundle", systemPrompt: "Base" });
  assert.match(guidance?.systemPrompt ?? "", /never invent business rules/i);
});
