import type { ContextWindowSnapshot } from "@t3tools/client-runtime/state/context-window";
import type {
  EnvironmentId,
  OrchestrationV2ThreadProjection,
  ThreadId,
} from "@t3tools/contracts";
import * as Option from "effect/Option";
import { useMemo } from "react";

import { useEnvironmentThread } from "../../state/threads";

export interface ContextBreakdownSegment {
  readonly id: "system" | "tools" | "assistant" | "user" | "reasoning";
  readonly label: string;
  readonly tokens: number;
  readonly percent: number;
  readonly color: string;
  readonly meta?: string;
}

export interface CompactionSummary {
  readonly count: number;
  readonly lastBefore: number | null;
  readonly lastAfter: number | null;
  readonly lastSavedPercent: number | null;
}

export interface SessionTotals {
  readonly turnCount: number;
  readonly totalInputTokens: number;
  readonly totalCachedTokens: number;
  readonly totalCacheCreationTokens: number;
  readonly totalOutputTokens: number;
  readonly totalReasoningTokens: number;
  readonly toolCallCount: number;
}

export interface ContextInspectorReport {
  readonly modelName: string | null;
  readonly usedTokens: number;
  readonly maxTokens: number | null;
  readonly remainingTokens: number | null;
  readonly usedPercent: number | null;
  readonly autoCompactThreshold: number | null;
  readonly tokensUntilCompact: number | null;
  readonly inputTokens: number | null;
  readonly cachedInputTokens: number | null;
  readonly cacheCreationTokens: number | null;
  readonly cacheHitRate: number | null;
  readonly outputTokens: number | null;
  readonly reasoningOutputTokens: number | null;
  readonly promptCacheExpiresAtMs: number | null;
  readonly cost: { readonly amount: number; readonly currency: string } | null;
  readonly sessionTotals: SessionTotals;
  readonly breakdown: ReadonlyArray<ContextBreakdownSegment>;
  readonly compaction: CompactionSummary;
}

function estimateTokens(text: string | null | undefined): number {
  if (!text || text.length === 0) return 0;
  let cjk = 0;
  const limit = Math.min(text.length, 200_000);
  for (let i = 0; i < limit; i += 1) {
    const code = text.charCodeAt(i);
    if (
      (code >= 0x4e00 && code <= 0x9fff) ||
      (code >= 0x3400 && code <= 0x4dbf) ||
      (code >= 0x3000 && code <= 0x303f) ||
      (code >= 0xff00 && code <= 0xffef)
    ) {
      cjk += 1;
    }
  }
  const scale = text.length > limit ? text.length / limit : 1;
  const other = limit - cjk;
  return Math.max(1, Math.round((cjk * 0.72 + other * 0.27) * scale));
}

function estimateUnknownPayloadTokens(value: unknown): number {
  if (value == null) return 0;
  if (typeof value === "string") return estimateTokens(value);
  try {
    const serialized = JSON.stringify(value);
    return serialized ? estimateTokens(serialized) : 0;
  } catch {
    return 0;
  }
}

function computeReport(
  projection: OrchestrationV2ThreadProjection | null,
  usage: ContextWindowSnapshot | null,
  fallbackModel: string | null,
): ContextInspectorReport {
  const usedTokens = usage?.usedTokens ?? 0;
  const maxTokens = usage?.maxTokens != null && usage.maxTokens > 0 ? usage.maxTokens : null;
  const remainingTokens =
    maxTokens !== null ? Math.max(0, Math.round(maxTokens - usedTokens)) : null;
  const usedPercent =
    usage != null && maxTokens !== null && usage.usedPercentage !== null
      ? Math.max(0, Math.min(100, usage.usedPercentage))
      : null;

  const autoCompactThreshold =
    usage?.autoCompactThreshold != null && usage.autoCompactThreshold > 0
      ? usage.autoCompactThreshold
      : null;
  const tokensUntilCompact =
    autoCompactThreshold !== null ? Math.max(0, autoCompactThreshold - usedTokens) : null;

  // Gather session-level stats & latest cache metadata from providerTurns
  let turnCount = 0;
  let totalInputTokens = 0;
  let totalCachedTokens = 0;
  let totalCacheCreationTokens = 0;
  let totalOutputTokens = 0;
  let totalReasoningTokens = 0;
  let latestCacheCreationTokens: number | null = null;
  let promptCacheExpiresAtMs: number | null = null;
  let latestModel: string | null = fallbackModel;

  const rolledBackRuns = new Set(
    projection
      ? projection.runs.filter((run) => run.status === "rolled_back").map((run) => run.id)
      : [],
  );
  const activeProviderThreadId = projection?.thread.activeProviderThreadId ?? null;

  if (projection) {
    const discardedAttempts = new Set(
      projection.attempts
        .filter((attempt) => rolledBackRuns.has(attempt.runId))
        .map((attempt) => attempt.id),
    );

    for (const turn of projection.providerTurns) {
      if (turn.promptDropped === true) continue;
      if (turn.runAttemptId !== null && discardedAttempts.has(turn.runAttemptId)) continue;
      turnCount += 1;
      if (turn.model) latestModel = turn.model;

      const tUsage = turn.turnTokenUsage;
      const liveUsage = turn.tokenUsage;

      const inp = tUsage?.inputTokens ?? liveUsage?.inputTokens ?? 0;
      const cached = tUsage?.cachedInputTokens ?? liveUsage?.cachedInputTokens ?? 0;
      const cacheWrite = tUsage?.cacheCreationTokens ?? 0;
      const out = tUsage?.outputTokens ?? liveUsage?.outputTokens ?? 0;
      const reasoning = tUsage?.reasoningTokens ?? liveUsage?.reasoningOutputTokens ?? 0;

      totalInputTokens += inp;
      totalCachedTokens += cached;
      totalCacheCreationTokens += cacheWrite;
      totalOutputTokens += out;
      totalReasoningTokens += reasoning;

      if (tUsage?.cacheCreationTokens !== undefined) {
        latestCacheCreationTokens = tUsage.cacheCreationTokens;
      }
      if (liveUsage?.promptCacheExpiresAt) {
        const parsed = Date.parse(liveUsage.promptCacheExpiresAt);
        if (Number.isFinite(parsed)) {
          promptCacheExpiresAtMs = parsed;
        }
      }
    }
  }

  const inputTokens = usage?.inputTokens ?? null;
  const cachedInputTokens = usage?.cachedInputTokens ?? null;
  const outputTokens = usage?.outputTokens ?? null;
  const reasoningOutputTokens = usage?.reasoningOutputTokens ?? null;

  // Compute cache hit rate: prefer latest turn exact input/cached; fallback to session totals
  let cacheHitRate: number | null = null;
  if (inputTokens !== null && inputTokens > 0 && cachedInputTokens !== null) {
    cacheHitRate = Math.max(0, Math.min(100, (cachedInputTokens / inputTokens) * 100));
  } else if (totalInputTokens > 0 && totalCachedTokens > 0) {
    cacheHitRate = Math.max(0, Math.min(100, (totalCachedTokens / totalInputTokens) * 100));
  }

  // Scan turnItems after the latest completed compaction for context composition estimate
  let userTokens = 0;
  let assistantTokens = 0;
  let reasoningTokens = 0;
  let toolTokens = 0;
  let contextToolCallCount = 0;
  let sessionToolCallCount = 0;
  let compactionCount = 0;
  let lastBefore: number | null = null;
  let lastAfter: number | null = null;

  if (projection) {
    const isRetiredProviderItem = (providerThreadId: string | null): boolean =>
      activeProviderThreadId !== null &&
      providerThreadId !== null &&
      providerThreadId !== activeProviderThreadId;

    const isToolItem = (type: string): boolean =>
      type === "command_execution" ||
      type === "file_change" ||
      type === "file_search" ||
      type === "web_search" ||
      type === "dynamic_tool" ||
      type === "subagent";

    let lastCompactionIdx = -1;
    for (let i = 0; i < projection.turnItems.length; i += 1) {
      const item = projection.turnItems[i]!;
      if (item.runId !== null && rolledBackRuns.has(item.runId)) continue;
      if (isToolItem(item.type)) {
        sessionToolCallCount += 1;
      }
      if (
        item.type === "compaction" &&
        item.status === "completed" &&
        !isRetiredProviderItem(item.providerThreadId)
      ) {
        compactionCount += 1;
        lastCompactionIdx = i;
        lastBefore = item.beforeTokenCount ?? null;
        lastAfter = item.afterTokenCount ?? null;
      }
    }

    const startIdx = lastCompactionIdx >= 0 ? lastCompactionIdx + 1 : 0;
    for (let i = startIdx; i < projection.turnItems.length; i += 1) {
      const item = projection.turnItems[i]!;
      if (item.runId !== null && rolledBackRuns.has(item.runId)) continue;
      if (isRetiredProviderItem(item.providerThreadId)) continue;
      switch (item.type) {
        case "user_message":
          userTokens += estimateTokens(item.text);
          break;
        case "assistant_message":
          assistantTokens += estimateTokens(item.text);
          break;
        case "proposed_plan":
          assistantTokens += estimateTokens(item.markdown);
          break;
        case "reasoning":
          reasoningTokens += estimateTokens(item.text);
          break;
        case "command_execution":
          contextToolCallCount += 1;
          toolTokens += estimateTokens(item.input) + estimateTokens(item.output);
          break;
        case "file_change":
          contextToolCallCount += 1;
          toolTokens +=
            estimateTokens(item.fileName) +
            estimateTokens(item.diffStr ?? item.newStr ?? item.oldStr);
          break;
        case "file_search":
          contextToolCallCount += 1;
          toolTokens +=
            estimateTokens(item.pattern) + estimateUnknownPayloadTokens(item.results);
          break;
        case "web_search":
          contextToolCallCount += 1;
          toolTokens +=
            estimateUnknownPayloadTokens(item.patterns) +
            estimateUnknownPayloadTokens(item.results);
          break;
        case "dynamic_tool":
          contextToolCallCount += 1;
          toolTokens +=
            estimateTokens(item.toolName) +
            estimateUnknownPayloadTokens(item.input) +
            estimateUnknownPayloadTokens(item.output);
          break;
        case "subagent":
          contextToolCallCount += 1;
          toolTokens +=
            estimateTokens(item.prompt) + estimateTokens(item.result);
          break;
        default:
          break;
      }
    }
  }

  // Reconcile estimated visible breakdown against actual reported usedTokens
  const visibleSum = userTokens + assistantTokens + reasoningTokens + toolTokens;
  const breakdown: ContextBreakdownSegment[] = [];

  if (usedTokens > 0 || visibleSum > 0) {
    let scaledUser = userTokens;
    let scaledAssistant = assistantTokens;
    let scaledReasoning = reasoningTokens;
    let scaledTools = toolTokens;
    let systemTokens = 0;

    if (usedTokens > 0) {
      if (visibleSum > usedTokens) {
        // Scale down proportionally when raw text estimate exceeds reported window
        const ratio = usedTokens / visibleSum;
        scaledUser = Math.round(userTokens * ratio);
        scaledAssistant = Math.round(assistantTokens * ratio);
        scaledReasoning = Math.round(reasoningTokens * ratio);
        scaledTools = Math.round(toolTokens * ratio);
      } else {
        systemTokens = Math.max(0, usedTokens - visibleSum);
      }
    }

    const candidates: Array<Omit<ContextBreakdownSegment, "percent">> = [
      {
        id: "system",
        label: "系统 / MCP / 隐藏上下文",
        tokens: systemTokens,
        color: "hsl(217 85% 58%)",
      },
      {
        id: "tools",
        label: "工具调用与输出",
        tokens: scaledTools,
        color: "hsl(38 92% 52%)",
        meta: contextToolCallCount > 0 ? `${contextToolCallCount} 次` : undefined,
      },
      {
        id: "assistant",
        label: "助手回复",
        tokens: scaledAssistant,
        color: "hsl(272 72% 60%)",
      },
      {
        id: "user",
        label: "用户消息",
        tokens: scaledUser,
        color: "hsl(152 68% 45%)",
      },
      {
        id: "reasoning",
        label: "思考过程",
        tokens: scaledReasoning,
        color: "hsl(215 16% 56%)",
      },
    ];

    const breakdownTotal = candidates.reduce((sum, seg) => sum + (seg.tokens > 0 ? seg.tokens : 0), 0);
    if (breakdownTotal > 0) {
      for (const seg of candidates) {
        if (seg.tokens <= 0) continue;
        breakdown.push({
          ...seg,
          percent: (seg.tokens / breakdownTotal) * 100,
        });
      }
    }
  }

  const lastSavedPercent =
    lastBefore !== null && lastAfter !== null && lastBefore > 0 && lastBefore > lastAfter
      ? Math.round(((lastBefore - lastAfter) / lastBefore) * 100)
      : null;

  return {
    modelName: latestModel,
    usedTokens,
    maxTokens,
    remainingTokens,
    usedPercent,
    autoCompactThreshold,
    tokensUntilCompact,
    inputTokens,
    cachedInputTokens,
    cacheCreationTokens: latestCacheCreationTokens,
    cacheHitRate,
    outputTokens,
    reasoningOutputTokens,
    promptCacheExpiresAtMs,
    cost: usage?.cost ?? null,
    sessionTotals: {
      turnCount,
      totalInputTokens,
      totalCachedTokens,
      totalCacheCreationTokens,
      totalOutputTokens,
      totalReasoningTokens,
      toolCallCount: sessionToolCallCount,
    },
    breakdown,
    compaction: {
      count: compactionCount,
      lastBefore,
      lastAfter,
      lastSavedPercent,
    },
  };
}

export function useContextInspectorReport(
  environmentId: EnvironmentId | null,
  threadId: ThreadId | null,
  usage: ContextWindowSnapshot | null,
  fallbackModel: string | null,
): ContextInspectorReport {
  const threadState = useEnvironmentThread(environmentId, threadId);
  const projection = Option.getOrNull(threadState.data);

  return useMemo(
    () => computeReport(projection, usage, fallbackModel),
    [projection, usage, fallbackModel],
  );
}
