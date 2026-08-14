import assert from "node:assert/strict";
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

test("Pi development harness loads extension tools, commands, and skill-backed aliases", () => {
  const harness = createPiDevHarness();
  okfExtension(harness.pi);

  assert.deepEqual(
    harness.commands.map((command) => command.name).sort(),
    ["okf-inspect", "okf-validate"],
  );
  assert.deepEqual(harness.tools.map((tool) => tool.name).sort(), [
    "okf_capture",
    "okf_diff",
    "okf_init",
    "okf_inspect",
    "okf_spec",
    "okf_validate",
  ]);
  assert.deepEqual(harness.hooks.map((hook) => hook.event).sort(), [
    "before_agent_start",
    "input",
    "session_start",
  ]);

  const input = harness.hooks.find((hook) => hook.event === "input");
  assert.ok(input);

  assert.deepEqual(input.handler({ text: "/okf-init focus on billing" }), {
    action: "transform",
    text: "/skill:okf Run the /okf-init workflow.\nArguments: focus on billing",
    images: undefined,
  });
  assert.deepEqual(input.handler({ text: "/okf-update session architecture decisions" }), {
    action: "transform",
    text: "/skill:okf Run the /okf-update workflow.\nArguments: session architecture decisions",
    images: undefined,
  });
  assert.deepEqual(input.handler({ text: "/okf-upgrade migrate timestamps" }), {
    action: "transform",
    text: "/skill:okf Run the /okf-upgrade workflow.\nArguments: migrate timestamps",
    images: undefined,
  });
  assert.deepEqual(input.handler({ text: "/okf-compact all aggressive" }), {
    action: "transform",
    text: "/skill:okf Run the /okf-compact workflow.\nArguments: all aggressive",
    images: undefined,
  });
  assert.deepEqual(input.handler({ text: "unrelated prompt" }), { action: "continue" });

  const beforeAgentStart = harness.hooks.find((hook) => hook.event === "before_agent_start");
  assert.ok(beforeAgentStart);
  const guidance = beforeAgentStart.handler({ prompt: "Create an OKF bundle", systemPrompt: "Base" });
  assert.match(guidance?.systemPrompt ?? "", /never invent business rules/i);
  assert.match(guidance?.systemPrompt ?? "", /okf_spec/);
});
