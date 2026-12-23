import type { EnvironmentId, OrchestrationV2ThreadProjection, ThreadId } from "@t3tools/contracts";
import * as DateTime from "effect/DateTime";
import * as Option from "effect/Option";
import { useEffect, useMemo, useRef, useState } from "react";

import { useEnvironmentThread } from "../../state/threads";

export interface TpsSnapshot {
  /** Tokens per second to display, or null when no generation has been measured yet. */
  readonly tps: number | null;
  /** True while a text/reasoning item is actively streaming tokens right now. */
  readonly isStreaming: boolean;
  /** True while a run is active before any tokens arrive in the current run. */
  readonly isWaitingFirstToken: boolean;
  /** True when the run is active in a non-text phase (e.g. executing tools), holding last decode TPS. */
  readonly isToolPaused: boolean;
  /** Whether the TPS comes from provider-reported outputTokens or client token estimation. */
  readonly source: "reported" | "estimated";
  /** Output tokens for the current or latest completed run. */
  readonly outputTokens: number | null;
  /** Active decode duration in milliseconds (excludes tool execution & prefill/TTFT). */
  readonly activeDecodeMs: number | null;
  /** Time to first token in milliseconds (for runs observed live). */
  readonly ttftMs: number | null;
}

const EMPTY_TPS_SNAPSHOT: TpsSnapshot = {
  tps: null,
  isStreaming: false,
  isWaitingFirstToken: false,
  isToolPaused: false,
  source: "estimated",
  outputTokens: null,
  activeDecodeMs: null,
  ttftMs: null,
};

/**
 * Industry-standard decode TPS constants:
 * - Gaps longer than MAX_ACTIVE_GAP_MS between text deltas indicate tool execution,
 *   thinking pause, or network stall; they are excluded from active decode time.
 * - Minimum decode duration & token floor avoid artificial spikes on tiny replies like "OK".
 */
const MAX_ACTIVE_GAP_MS = 1_600;
const SLIDING_WINDOW_MS = 3_000;
const MIN_DECODE_MS = 300;
const MIN_DECODE_TOKENS = 6;
const MAX_PLAUSIBLE_TPS = 800;

/**
 * Lightweight BPE-like token estimator:
 * CJK / full-width chars average ~0.72 tok/char; Latin/code averages ~0.27 tok/char.
 */
function estimateTokensFromText(text: string): number {
  if (text.length === 0) return 0;
  let cjkCount = 0;
  for (let i = 0; i < text.length; i += 1) {
    const code = text.charCodeAt(i);
    if (
      (code >= 0x4e00 && code <= 0x9fff) ||
      (code >= 0x3400 && code <= 0x4dbf) ||
      (code >= 0x3000 && code <= 0x303f) ||
      (code >= 0xff00 && code <= 0xffef)
    ) {
      cjkCount += 1;
    }
  }
  const otherCount = text.length - cjkCount;
  return Math.max(1, Math.round(cjkCount * 0.72 + otherCount * 0.27));
}

function toEpochMs(value: DateTime.Utc | string | null | undefined): number | null {
  if (value == null) return null;
  if (typeof value === "string") {
    const parsed = Date.parse(value);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return DateTime.toEpochMillis(value);
}

interface StreamItemSample {
  readonly id: string;
  readonly tokens: number;
  readonly streaming: boolean;
  readonly startedMs: number | null;
  readonly completedMs: number | null;
  readonly updatedMs: number | null;
}

interface ExtractedRunMetrics {
  readonly runId: string | null;
  readonly runStartedMs: number | null;
  readonly isRunActive: boolean;
  readonly activeStreamingItemId: string | null;
  readonly activeStreamingTokens: number;
  readonly totalEstimatedTokens: number;
  /** Sum of per-item (completedAt/updatedAt - startedAt) for text/reasoning items only (excludes tool calls). */
  readonly itemReportedDecodeMs: number;
  readonly reportedOutputTokens: number | null;
  readonly isRunCompleted: boolean;
}

function extractRunMetrics(projection: OrchestrationV2ThreadProjection | null): ExtractedRunMetrics {
  if (!projection) {
    return {
      runId: null,
      runStartedMs: null,
      isRunActive: false,
      activeStreamingItemId: null,
      activeStreamingTokens: 0,
      totalEstimatedTokens: 0,
      itemReportedDecodeMs: 0,
      reportedOutputTokens: null,
      isRunCompleted: false,
    };
  }

  const activeRun =
    projection.runs.findLast(
      (run) =>
        run.status === "running" ||
        run.status === "starting" ||
        run.status === "preparing",
    ) ?? null;
  const targetRun = activeRun ?? projection.runs.at(-1) ?? null;
  const runId = targetRun?.id ?? null;
  const isRunActive = activeRun !== null;
  const runStartedMs = toEpochMs(targetRun?.startedAt ?? targetRun?.requestedAt);

  const textItems: StreamItemSample[] = [];
  if (runId !== null) {
    for (const item of projection.turnItems) {
      if (item.runId !== runId) continue;
      if (item.type === "assistant_message" || item.type === "reasoning") {
        textItems.push({
          id: item.id,
          tokens: estimateTokensFromText(item.text),
          streaming: item.streaming,
          startedMs: toEpochMs(item.startedAt),
          completedMs: toEpochMs(item.completedAt),
          updatedMs: toEpochMs(item.updatedAt),
        });
      } else if (item.type === "proposed_plan") {
        textItems.push({
          id: item.id,
          tokens: estimateTokensFromText(item.markdown),
          streaming: item.streaming,
          startedMs: toEpochMs(item.startedAt),
          completedMs: toEpochMs(item.completedAt),
          updatedMs: toEpochMs(item.updatedAt),
        });
      }
    }
  }

  const activeStreamingItem = textItems.findLast((item) => item.streaming) ?? null;

  let totalEstimatedTokens = 0;
  let itemReportedDecodeMs = 0;
  for (const item of textItems) {
    totalEstimatedTokens += item.tokens;
    const endMs = item.completedMs ?? item.updatedMs;
    if (item.startedMs !== null && endMs !== null && endMs > item.startedMs && item.tokens > 0) {
      itemReportedDecodeMs += endMs - item.startedMs;
    }
  }

  // Sum provider-reported outputTokens across turns belonging to this run's attempts
  let reportedOutputTokens: number | null = null;
  if (runId !== null) {
    const attemptIds = new Set(
      projection.attempts.filter((attempt) => attempt.runId === runId).map((attempt) => attempt.id),
    );
    let turnSum = 0;
    let hasReported = false;
    for (const turn of projection.providerTurns) {
      if (turn.runAttemptId !== null && !attemptIds.has(turn.runAttemptId)) continue;
      const out = turn.turnTokenUsage?.outputTokens ?? turn.tokenUsage?.outputTokens;
      if (typeof out === "number" && out > 0) {
        turnSum += out;
        hasReported = true;
      }
    }
    if (hasReported) {
      reportedOutputTokens = turnSum;
    } else {
      const latestTurn = projection.providerTurns.findLast(
        (turn) =>
          turn.turnTokenUsage?.outputTokens !== undefined ||
          turn.tokenUsage?.outputTokens !== undefined,
      );
      const fallbackOut =
        latestTurn?.turnTokenUsage?.outputTokens ?? latestTurn?.tokenUsage?.outputTokens ?? null;
      if (typeof fallbackOut === "number" && fallbackOut > 0) {
        reportedOutputTokens = fallbackOut;
      }
    }
  }

  const isRunCompleted =
    targetRun !== null &&
    (targetRun.status === "completed" ||
      targetRun.status === "interrupted" ||
      targetRun.status === "failed");

  return {
    runId,
    runStartedMs,
    isRunActive,
    activeStreamingItemId: activeStreamingItem?.id ?? null,
    activeStreamingTokens: activeStreamingItem?.tokens ?? 0,
    totalEstimatedTokens,
    itemReportedDecodeMs,
    reportedOutputTokens,
    isRunCompleted,
  };
}

interface RunTracker {
  runKey: string | null;
  runStartedMs: number | null;
  firstTokenMs: number | null;
  /** Accumulated active decode time across all text/reasoning bursts in this run (excludes tool calls). */
  accumulatedDecodeMs: number;
  /** Accumulated delta tokens observed during active streaming in this run. */
  accumulatedDeltaTokens: number;
  /** Current streaming item tracking */
  currentItemId: string | null;
  lastItemTokens: number;
  lastDeltaAt: number | null;
  windowSamples: Array<{ at: number; tokens: number }>;
  emaTps: number | null;
}

interface LiveDisplayState {
  readonly runKey: string | null;
  readonly liveTps: number | null;
  readonly activeDecodeMs: number | null;
  readonly ttftMs: number | null;
  readonly observedTokens: number;
}

export function useLiveTps(
  environmentId: EnvironmentId | null,
  threadId: ThreadId | null,
): TpsSnapshot {
  const threadState = useEnvironmentThread(environmentId, threadId);
  const projection = Option.getOrNull(threadState.data);
  const metrics = useMemo(() => extractRunMetrics(projection), [projection]);

  const trackerRef = useRef<RunTracker>({
    runKey: null,
    runStartedMs: null,
    firstTokenMs: null,
    accumulatedDecodeMs: 0,
    accumulatedDeltaTokens: 0,
    currentItemId: null,
    lastItemTokens: 0,
    lastDeltaAt: null,
    windowSamples: [],
    emaTps: null,
  });

  // Preserve observed decode metrics per run so settling/re-renders keep accurate active decode time
  const settledMapRef = useRef<
    Map<string, { activeDecodeMs: number; ttftMs: number | null; lastTps: number | null; tokens: number }>
  >(new Map());

  const [liveDisplay, setLiveDisplay] = useState<LiveDisplayState>({
    runKey: null,
    liveTps: null,
    activeDecodeMs: null,
    ttftMs: null,
    observedTokens: 0,
  });

  const runKey =
    environmentId && threadId && metrics.runId
      ? `${environmentId}:${threadId}:${metrics.runId}`
      : null;

  useEffect(() => {
    const tracker = trackerRef.current;
    if (runKey === null) {
      tracker.runKey = null;
      return;
    }

    const now = Date.now();

    // Reset tracker on new run
    if (tracker.runKey !== runKey) {
      tracker.runKey = runKey;
      tracker.runStartedMs = metrics.runStartedMs ?? now;
      tracker.firstTokenMs = null;
      tracker.accumulatedDecodeMs = 0;
      tracker.accumulatedDeltaTokens = 0;
      tracker.currentItemId = null;
      tracker.lastItemTokens = 0;
      tracker.lastDeltaAt = null;
      tracker.windowSamples = [];
      tracker.emaTps = null;
    }

    const streamingId = metrics.activeStreamingItemId;
    const streamingTokens = metrics.activeStreamingTokens;

    if (streamingId !== null && streamingTokens > 0) {
      // Record TTFT on the very first token arrival of this run
      if (tracker.firstTokenMs === null) {
        tracker.firstTokenMs = now;
      }

      // Switched to a new text/reasoning item (e.g. after a tool call completed)
      if (tracker.currentItemId !== streamingId) {
        tracker.currentItemId = streamingId;
        tracker.lastItemTokens = streamingTokens;
        tracker.lastDeltaAt = now;
        tracker.windowSamples = [{ at: now, tokens: streamingTokens }];
      } else if (streamingTokens > tracker.lastItemTokens) {
        const deltaTokens = streamingTokens - tracker.lastItemTokens;
        const gapMs = tracker.lastDeltaAt !== null ? now - tracker.lastDeltaAt : 0;

        if (gapMs > 0 && gapMs <= MAX_ACTIVE_GAP_MS) {
          // Active continuous decode burst — accumulate decode time & tokens
          tracker.accumulatedDecodeMs += gapMs;
          tracker.accumulatedDeltaTokens += deltaTokens;
          tracker.windowSamples.push({ at: now, tokens: streamingTokens });
          const cutoff = now - SLIDING_WINDOW_MS;
          while (tracker.windowSamples.length > 2 && tracker.windowSamples[0]!.at < cutoff) {
            tracker.windowSamples.shift();
          }
        } else if (gapMs > MAX_ACTIVE_GAP_MS) {
          // Resumed after a pause/stall — start a fresh sliding window without counting idle gap
          tracker.windowSamples = [{ at: now, tokens: streamingTokens }];
        }

        tracker.lastItemTokens = streamingTokens;
        tracker.lastDeltaAt = now;
      }

      // Compute instant TPS strictly over active contiguous sliding window
      let instantTps: number | null = null;
      if (tracker.windowSamples.length >= 2) {
        const oldest = tracker.windowSamples[0]!;
        const newest = tracker.windowSamples[tracker.windowSamples.length - 1]!;
        const dt = newest.at - oldest.at;
        const dTok = newest.tokens - oldest.tokens;
        if (dt >= MIN_DECODE_MS && dTok >= MIN_DECODE_TOKENS) {
          instantTps = (dTok * 1000) / dt;
        }
      }
      // Fallback to run-wide active decode average if current burst just started
      if (
        instantTps === null &&
        tracker.accumulatedDecodeMs >= MIN_DECODE_MS &&
        tracker.accumulatedDeltaTokens >= MIN_DECODE_TOKENS
      ) {
        instantTps = (tracker.accumulatedDeltaTokens * 1000) / tracker.accumulatedDecodeMs;
      }

      if (
        instantTps !== null &&
        Number.isFinite(instantTps) &&
        instantTps > 0 &&
        instantTps <= MAX_PLAUSIBLE_TPS
      ) {
        tracker.emaTps =
          tracker.emaTps === null ? instantTps : tracker.emaTps * 0.6 + instantTps * 0.4;
      }

      const ttftMs =
        tracker.firstTokenMs !== null && tracker.runStartedMs !== null
          ? Math.max(0, tracker.firstTokenMs - tracker.runStartedMs)
          : null;

      settledMapRef.current.set(runKey, {
        activeDecodeMs: tracker.accumulatedDecodeMs,
        ttftMs,
        lastTps: tracker.emaTps,
        tokens: Math.max(metrics.totalEstimatedTokens, tracker.accumulatedDeltaTokens),
      });

      setLiveDisplay({
        runKey,
        liveTps: tracker.emaTps,
        activeDecodeMs: tracker.accumulatedDecodeMs > 0 ? tracker.accumulatedDecodeMs : null,
        ttftMs,
        observedTokens: Math.max(metrics.totalEstimatedTokens, tracker.accumulatedDeltaTokens),
      });
    } else if (settledMapRef.current.has(runKey)) {
      // Currently paused (e.g. tool call running) or run settled: freeze previous decode stats cleanly
      const settled = settledMapRef.current.get(runKey)!;
      setLiveDisplay((prev) =>
        prev.runKey === runKey && prev.liveTps === settled.lastTps
          ? prev
          : {
              runKey,
              liveTps: settled.lastTps,
              activeDecodeMs: settled.activeDecodeMs > 0 ? settled.activeDecodeMs : null,
              ttftMs: settled.ttftMs,
              observedTokens: settled.tokens,
            },
      );
    }
  }, [
    runKey,
    metrics.runStartedMs,
    metrics.activeStreamingItemId,
    metrics.activeStreamingTokens,
    metrics.totalEstimatedTokens,
  ]);

  if (!projection || runKey === null) {
    return EMPTY_TPS_SNAPSHOT;
  }

  const matchingLive = liveDisplay.runKey === runKey ? liveDisplay : null;
  const isActivelyStreaming = metrics.activeStreamingItemId !== null;
  const isToolPaused = metrics.isRunActive && !isActivelyStreaming && metrics.totalEstimatedTokens > 0;
  const isWaitingFirstToken = metrics.isRunActive && metrics.totalEstimatedTokens === 0;

  // 1. Actively streaming or paused on a tool call mid-run: show live decode TPS (never diluted by tool time)
  if (metrics.isRunActive) {
    return {
      tps: matchingLive?.liveTps ?? null,
      isStreaming: isActivelyStreaming,
      isWaitingFirstToken,
      isToolPaused,
      source: "estimated",
      outputTokens:
        metrics.totalEstimatedTokens > 0
          ? metrics.totalEstimatedTokens
          : (matchingLive?.observedTokens ?? null),
      activeDecodeMs: matchingLive?.activeDecodeMs ?? null,
      ttftMs: matchingLive?.ttftMs ?? null,
    };
  }

  // 2. Settled run: compute true decode TPS excluding tool-call execution latency
  // Prefer client-observed active decode ms (which strictly excludes pauses/tools),
  // falling back to server per-text-item (completedAt - startedAt) sum (also excludes tools).
  const activeDecodeMs =
    matchingLive?.activeDecodeMs != null && matchingLive.activeDecodeMs >= MIN_DECODE_MS
      ? matchingLive.activeDecodeMs
      : metrics.itemReportedDecodeMs >= MIN_DECODE_MS
        ? metrics.itemReportedDecodeMs
        : null;

  // 2a. If we have provider-reported outputTokens and clean active decode time, use exact ratio when plausible
  if (
    metrics.isRunCompleted &&
    metrics.reportedOutputTokens !== null &&
    metrics.reportedOutputTokens >= MIN_DECODE_TOKENS &&
    activeDecodeMs !== null
  ) {
    const exactTps = (metrics.reportedOutputTokens * 1000) / activeDecodeMs;
    if (Number.isFinite(exactTps) && exactTps > 0 && exactTps <= MAX_PLAUSIBLE_TPS) {
      return {
        tps: exactTps,
        isStreaming: false,
        isWaitingFirstToken: false,
        isToolPaused: false,
        source: "reported",
        outputTokens: metrics.reportedOutputTokens,
        activeDecodeMs,
        ttftMs: matchingLive?.ttftMs ?? null,
      };
    }
  }

  // 2b. Otherwise prefer live-observed smoothed decode TPS
  if (matchingLive?.liveTps != null) {
    return {
      tps: matchingLive.liveTps,
      isStreaming: false,
      isWaitingFirstToken: false,
      isToolPaused: false,
      source: "estimated",
      outputTokens: metrics.reportedOutputTokens ?? (matchingLive.observedTokens || null),
      activeDecodeMs: matchingLive.activeDecodeMs,
      ttftMs: matchingLive.ttftMs,
    };
  }

  // 2c. Historical thread fallback: per-item estimated tokens / per-item decode duration
  if (
    metrics.totalEstimatedTokens >= MIN_DECODE_TOKENS &&
    metrics.itemReportedDecodeMs >= MIN_DECODE_MS
  ) {
    const histTps = (metrics.totalEstimatedTokens * 1000) / metrics.itemReportedDecodeMs;
    if (Number.isFinite(histTps) && histTps > 0 && histTps <= MAX_PLAUSIBLE_TPS) {
      return {
        tps: histTps,
        isStreaming: false,
        isWaitingFirstToken: false,
        isToolPaused: false,
        source: "estimated",
        outputTokens: metrics.reportedOutputTokens ?? metrics.totalEstimatedTokens,
        activeDecodeMs: metrics.itemReportedDecodeMs,
        ttftMs: null,
      };
    }
  }

  return EMPTY_TPS_SNAPSHOT;
}
