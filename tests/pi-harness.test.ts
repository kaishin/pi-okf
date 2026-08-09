import assert from "node:assert/strict";
import test from "node:test";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import okfExtension from "../extensions/okf.ts";

type Command = { name: string; handler: (args: string, ctx: any) => Promise<void> };
type Tool = { name: string };
type Hook = { event: string; handler: (event: any, ctx?: any) => any };

function createPiDevHarness(): { pi: ExtensionAPI; commands: Command[]; tools: Tool[]; hooks: Hook[]; sent: string[] } {
  const commands: Command[] = [];
  const tools: Tool[] = [];
  const hooks: Hook[] = [];
  const sent: string[] = [];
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
    sendUserMessage(text: string) {
      sent.push(text);
    },
  } as unknown as ExtensionAPI;
  return { pi, commands, tools, hooks, sent };
}

test("Pi development harness loads the extension's public API and hooks", async () => {
  const harness = createPiDevHarness();
  okfExtension(harness.pi);

  assert.deepEqual(
    harness.commands.map((command) => command.name).sort(),
    ["okf-compact", "okf-init", "okf-inspect", "okf-update", "okf-validate"],
  );
  assert.deepEqual(harness.tools.map((tool) => tool.name).sort(), ["okf_capture", "okf_diff", "okf_init", "okf_inspect", "okf_validate"]);
  assert.deepEqual(harness.hooks.map((hook) => hook.event).sort(), ["before_agent_start", "session_start"]);

  const { sent } = harness;
  const commandContext = {};

  const init = harness.commands.find((command) => command.name === "okf-init");
  assert.ok(init);
  await init.handler("focus on billing", commandContext);
  assert.match(sent[0] ?? "", /Initialize an OKF bundle/);
  assert.match(sent[0] ?? "", /Additional user guidance: focus on billing/);

  const update = harness.commands.find((command) => command.name === "okf-update");
  assert.ok(update);
  await update.handler("", commandContext);
  assert.match(sent[1] ?? "", /Source mode: \*\*repo\*\*/);
  await update.handler("diff origin/main billing", commandContext);
  assert.match(sent[2] ?? "", /Source mode: \*\*diff\*\*/);
  assert.match(sent[2] ?? "", /origin\/main billing/);
  await update.handler("session architecture decisions", commandContext);
  assert.match(sent[3] ?? "", /Source mode: \*\*session\*\*/);
  assert.match(sent[3] ?? "", /not log-only/);
  assert.match(sent[3] ?? "", /architecture decisions/);
  await update.handler("refresh metrics", commandContext);
  assert.match(sent[4] ?? "", /Source mode: \*\*repo\*\*/);
  assert.match(sent[4] ?? "", /refresh metrics/);

  const compact = harness.commands.find((command) => command.name === "okf-compact");
  assert.ok(compact);
  await compact.handler("aggressive drop everything before June", commandContext);
  assert.match(sent[5] ?? "", /Scope: \*\*logs\*\*/);
  assert.match(sent[5] ?? "", /`aggressive` aggressiveness level/);
  assert.match(sent[5] ?? "", /Additional focus or guidance: drop everything before June/);
  await compact.handler("", commandContext);
  assert.match(sent[6] ?? "", /Scope: \*\*logs\*\*/);
  assert.match(sent[6] ?? "", /`balanced` aggressiveness level/);
  await compact.handler("all aggressive metrics only", commandContext);
  assert.match(sent[7] ?? "", /Scope: \*\*all\*\*/);
  assert.match(sent[7] ?? "", /whole bundle/);
  assert.match(sent[7] ?? "", /`aggressive` aggressiveness level/);
  assert.match(sent[7] ?? "", /Additional focus or guidance: metrics only/);

  const beforeAgentStart = harness.hooks.find((hook) => hook.event === "before_agent_start");
  assert.ok(beforeAgentStart);
  const guidance = beforeAgentStart.handler({ prompt: "Create an OKF bundle", systemPrompt: "Base" });
  assert.match(guidance?.systemPrompt ?? "", /never invent business rules/i);
});
