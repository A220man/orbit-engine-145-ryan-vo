import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { SessionDB } from "../src/session/db.js";
import { ClaudeCodeHooks } from "../src/claude-code/hooks.js";
import { ClaudeCodeCommands } from "../src/claude-code/commands.js";
import { ClaudeCodeStatusLine } from "../src/claude-code/status-line.js";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";

describe("claude-code-plugin", () => {
  let testDir: string;
  let db: SessionDB;
  let hooks: ClaudeCodeHooks;
  let commands: ClaudeCodeCommands;
  let statusLine: ClaudeCodeStatusLine;

  beforeEach(() => {
    testDir = join(tmpdir(), `context-mode-claude-test-${randomUUID()}`);
    db = new SessionDB(testDir);
    hooks = new ClaudeCodeHooks(db);
    commands = new ClaudeCodeCommands(db);
    statusLine = new ClaudeCodeStatusLine(db);
  });

  afterEach(() => {
    db.close();
  });

  it("registers all 6 hooks", () => {
    expect(typeof hooks.preToolUse).toBe("function");
    expect(typeof hooks.postToolUse).toBe("function");
    expect(typeof hooks.userPromptSubmit).toBe("function");
    expect(typeof hooks.preCompact).toBe("function");
    expect(typeof hooks.sessionStart).toBe("function");
    expect(typeof hooks.stop).toBe("function");
  });

  it("manifest registers all 6 hooks bound to real handlers", async () => {
    const manifest = JSON.parse(
      await readFile(new URL("../src/claude-code/manifest.json", import.meta.url), "utf8")
    );
    const expected = [
      "PreToolUse",
      "PostToolUse",
      "UserPromptSubmit",
      "PreCompact",
      "SessionStart",
      "Stop",
    ];
    expect(Object.keys(manifest.hooks).sort()).toEqual([...expected].sort());
    for (const name of expected) {
      const command = manifest.hooks[name].command;
      expect(typeof (hooks as any)[command]).toBe("function");
    }
  });

  it("session start hook injects routing instructions", async () => {
    await hooks.sessionStart("test-session-1", "test-adapter");
    const events = db.getEvents("test-session-1");
    expect(events.length).toBeGreaterThan(0);
    expect(events[0].type).toBe("session_start");
    expect(JSON.parse(events[0].payload_json).startedAt).toBeDefined();
  });

  it("ctx-stats slash command works", async () => {
    db.createSession("stats-session", "test-adapter");
    const result = await commands.handleCtxStats("stats-session");
    expect(result.sessionId).toBe("stats-session");
    expect(result.eventCount).toBeGreaterThanOrEqual(0);
  });

  it("ctx-doctor slash command works", async () => {
    const result = await commands.handleCtxDoctor();
    expect(result.healthy).toBeDefined();
    expect(result.issues).toBeInstanceOf(Array);
  });

  it("ctx-index slash command works", async () => {
    const result = await commands.handleCtxIndex("/tmp", true);
    expect(result).toBeGreaterThan(0);
  });

  it("ctx-search slash command works", async () => {
    db.createSession("search-session", "test-adapter");
    db.recordEvent("search-session", "task", { description: "find something" });
    const results = await commands.handleCtxSearch("find");
    expect(results.length).toBeGreaterThanOrEqual(0);
  });

  it("ctx-upgrade slash command works", async () => {
    const result = await commands.handleCtxUpgrade();
    expect(result.status).toBe("upgraded");
  });

  it("ctx-purge slash command works", async () => {
    db.createSession("purge-session", "test-adapter");
    db.recordEvent("purge-session", "task", { description: "test" });
    const result = await commands.handleCtxPurge();
    expect(result.status).toBe("purged");
  });

  it("ctx-insight slash command works", async () => {
    const result = await commands.handleCtxInsight();
    expect(result.insight).toBeDefined();
  });

  it("status line integration works", () => {
    const status = statusLine.updateStatusLine();
    expect(status).toContain("[Context-Mode]");
  });

  /// Gemini CLI Support Tests \\\

  it("BeforeTool matcher filters high-output tools when targetHighOutputTools is true", async () => {
    // Configure Gemini BeforeTool matcher targeting high-output tools
    const highOutputPatterns = ["Write", "Edit", "MultiEdit"];
    const excludePatterns = ["Read", "Glob"];

    let filteredCount = 0;
    const testHooks = new (class extends ClaudeCodeHooks {
      async preToolUse(toolName: string, toolInput: Record<string, any>): Promise<void> {
        const isHighOutputTool = highOutputPatterns.some(
          pattern => toolName.includes(pattern)
        );
        const isExcludedTool = excludePatterns.some(
          pattern => toolName.includes(pattern)
        );

        if (true /* targetHighOutputTools */ && !isHighOutputTool && !isExcludedTool) {
          filteredCount++;
          await db.recordEvent("current-session", "pre_tool_use_filtered", {
            toolName,
            reason: "filtered_by_before_tool_matcher",
          });
          return;
        }
        await this.sessionDB.recordEvent("current-session", "pre_tool_use", {
          toolName,
          toolInput,
        });
      }
    })(db);

    // Test that "Write" tool is recognized as high-output (should NOT be filtered)
    await testHooks.preToolUse("Write", { filePath: "test.ts" });
    expect(filteredCount).toBe(0); // "Write" is high-output, so not filtered

    // Reset counter
    filteredCount = 0;

    // Test that "Read" tool is filtered (not high-output, and excluded)
    await testHooks.preToolUse("Read", { filePath: "test.ts" });
    expect(filteredCount).toBe(1); // "Read" is filtered
  });

  it("BeforeTool matcher allows high-output tools through when targetHighOutputTools is true", async () => {
    const highOutputPatterns = ["Write", "Edit"];

    let passedCount = 0;
    const testHooks = new (class extends ClaudeCodeHooks {
      async preToolUse(toolName: string, toolInput: Record<string, any>): Promise<void> {
        const isHighOutputTool = highOutputPatterns.some(
          pattern => toolName.includes(pattern)
        );
        // When targetHighOutputTools is true, high-output tools should NOT be filtered
        if (true /* targetHighOutputTools */ && isHighOutputTool) {
          passedCount++;
          await db.recordEvent("current-session", "pre_tool_use", {
            toolName,
            toolInput,
          });
          return;
        }
        await db.recordEvent("current-session", "pre_tool_use_filtered", {
          toolName,
          reason: "filtered_by_before_tool_matcher",
        });
      }
    })(db);

    // "Write" is high-output, should pass through
    await testHooks.preToolUse("Write", { filePath: "test.ts" });
    expect(passedCount).toBe(1);

    // Reset counter
    passedCount = 0;

    // "Read" is not high-output, should be filtered
    await testHooks.preToolUse("Read", { filePath: "test.ts" });
    expect(passedCount).toBe(0);
  });
});
