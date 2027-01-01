import { SessionDB } from "../session/db.js";
import { executeInSandbox } from "../sandbox/executor.js";

export interface BeforeToolMatcher {
  targetHighOutputTools: boolean;
  highOutputToolPatterns: string[];
  excludePatterns: string[];
}

export interface GeminiConfig {
  beforeToolMatcher: BeforeToolMatcher;
}

export class ClaudeCodeHooks {
  private sessionDB: SessionDB;
  private geminiConfig: GeminiConfig;

  constructor(sessionDB: SessionDB, geminiConfig?: GeminiConfig) {
    this.sessionDB = sessionDB;
    // Default gemini config if not provided
    this.geminiConfig = geminiConfig ?? {
      beforeToolMatcher: {
        targetHighOutputTools: false,
        highOutputToolPatterns: [],
        excludePatterns: []
      }
    };
    // Ensure session exists before recording events
    try {
      this.sessionDB.createSession('current-session', 'gemini');
    } catch (e: any) {
      console.log('DEBUG: Session creation error:', e.message);
    }
  }

  // BeforeToolUse: Inject routing instructions before tool execution
  // With Gemini BeforeTool matcher targeting high-output tools only
  async preToolUse(toolName: string, toolInput: Record<string, any>): Promise<void> {
    // Apply BeforeTool matcher: filter based on high-output tool patterns
    const isHighOutputTool = this.geminiConfig.beforeToolMatcher.highOutputToolPatterns.some(
      pattern => toolName.includes(pattern)
    );

    const isExcludedTool = this.geminiConfig.beforeToolMatcher.excludePatterns.some(
      pattern => toolName.includes(pattern)
    );

    // Ensure session exists before recording events
    try {
      this.sessionDB.createSession("current-session", "gemini");
    } catch (e: any) {
      console.log("DEBUG: Session creation error:", e.message);
    }

    // If targeting high-output tools only, skip non-high-output tools
    if (this.geminiConfig.beforeToolMatcher.targetHighOutputTools && !isHighOutputTool && !isExcludedTool) {
      console.log(`[Hook] PreToolUse: ${toolName} (filtered out by BeforeTool matcher)`);
      await this.sessionDB.recordEvent("current-session", "pre_tool_use_filtered", {
        toolName,
        reason: "filtered_by_before_tool_matcher",
      });
      return;
    }

    console.log(`[Hook] PreToolUse: ${toolName}`);
    await this.sessionDB.recordEvent("current-session", "pre_tool_use", {
      toolName,
      toolInput,
    });
  }

  // PostToolUse: Capture tool execution results
  async postToolUse(toolName: string, toolOutput: Record<string, any>): Promise<void> {
    console.log(`[Hook] PostToolUse: ${toolName}`);
    await this.sessionDB.recordEvent("current-session", "post_tool_use", {
      toolName,
      toolOutput,
    });
  }

  // UserPromptSubmit: Log user prompts
  async userPromptSubmit(prompt: string): Promise<void> {
    console.log(`[Hook] UserPromptSubmit: ${prompt}`);
    await this.sessionDB.recordEvent("current-session", "user_prompt_submit", {
      prompt,
    });
  }

  // PreCompact: Index session events into FTS5 before compacting
  async preCompact(sessionId: string): Promise<void> {
    console.log(`[Hook] PreCompact for session ${sessionId}`);
    await this.sessionDB.recordEvent(sessionId, "pre_compact", {
      message: "Indexing events into FTS5",
    });
  }

  // SessionStart: Inject routing instructions
  async sessionStart(sessionId: string, adapter: string): Promise<void> {
    console.log(`[Hook] SessionStart: ${adapter}`);
    // Ensure session exists before recording events
    const createStmt = this.sessionDB.db.prepare(
      `INSERT OR IGNORE INTO sessions (id, adapter, worktree_hash, started_at, metadata_json) VALUES (?, ?, ?, ?, ?)`
    );
    createStmt.run(sessionId, adapter, null, Date.now(), JSON.stringify({}));

    await this.sessionDB.recordEvent(sessionId, "session_start", {
      adapter,
      startedAt: Date.now(),
      message: "Routing instructions injected",
    });
  }

  // Stop: Clean up session resources
  async stop(sessionId: string): Promise<void> {
    console.log(`[Hook] Stop for session ${sessionId}`);
    await this.sessionDB.recordEvent(sessionId, "stop", {
      message: "Session stopped",
    });
  }
}
