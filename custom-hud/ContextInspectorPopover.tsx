import type { ContextWindowSnapshot } from "@t3tools/client-runtime/state/context-window";
import type { EnvironmentId, ThreadId } from "@t3tools/contracts";
import { Link } from "@tanstack/react-router";
import {
  ArrowUpRightIcon,
  ClockIcon,
  GitForkIcon,
  Minimize2Icon,
  RotateCcwIcon,
  SparklesIcon,
} from "lucide-react";
import { useEffect, useState } from "react";

import { useFormattingLocale } from "../../i18n/I18nProvider";
import { formatContextWindowTokens } from "../../lib/contextWindow";
import { cn } from "../../lib/utils";
import { readUsagePagePreferences, saveUsagePagePreferences } from "../usage/usagePagePreferences";
import { useContextInspectorReport } from "./contextInspectorData";

export interface ContextInspectorActions {
  readonly onCompactContext?: (() => void) | undefined;
  readonly compactDisabled?: boolean | undefined;
  readonly compactUnavailable?: boolean | undefined;
  readonly onFreshSession?: (() => void) | undefined;
  readonly onForkLatest?: ((consumeCommand: () => boolean) => Promise<void> | void) | undefined;
}

function formatCountdown(remainingMs: number): string {
  const totalSec = Math.max(0, Math.floor(remainingMs / 1000));
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  if (mins >= 60) {
    const hours = Math.floor(mins / 60);
    const remMins = mins % 60;
    return `${hours}h ${remMins}m`;
  }
  if (mins > 0) return `${mins}m ${secs.toString().padStart(2, "0")}s`;
  return `${secs}s`;
}

function formatCost(cost: { readonly amount: number; readonly currency: string }): string {
  if (cost.currency.toUpperCase() === "USD") {
    return cost.amount < 0.01 ? `$${cost.amount.toFixed(4)}` : `$${cost.amount.toFixed(2)}`;
  }
  return `${cost.amount.toFixed(2)} ${cost.currency}`;
}

function openUsagePage() {
  saveUsagePagePreferences({ ...readUsagePagePreferences(), metric: "overview" });
}

export function ContextInspectorContent({
  environmentId,
  threadId,
  usage,
  model,
  accentColor,
  actions,
  onClose,
}: {
  readonly environmentId: EnvironmentId;
  readonly threadId: ThreadId | null;
  readonly usage: ContextWindowSnapshot | null;
  readonly model: string | null;
  readonly accentColor: string;
  readonly actions: ContextInspectorActions;
  readonly onClose: () => void;
}) {
  const locale = useFormattingLocale();
  const report = useContextInspectorReport(environmentId, threadId, usage, model);

  // Live 1s ticker only when a prompt cache expiration timestamp is present
  const [nowMs, setNowMs] = useState(() => Date.now());
  useEffect(() => {
    if (report.promptCacheExpiresAtMs === null) return;
    const timer = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [report.promptCacheExpiresAtMs]);

  const formattedUsed = formatContextWindowTokens(report.usedTokens, locale);
  const formattedMax =
    report.maxTokens !== null ? formatContextWindowTokens(report.maxTokens, locale) : null;
  const formattedRemaining =
    report.remainingTokens !== null
      ? formatContextWindowTokens(report.remainingTokens, locale)
      : null;

  const compactTickPct =
    report.maxTokens !== null &&
    report.autoCompactThreshold !== null &&
    report.autoCompactThreshold < report.maxTokens
      ? (report.autoCompactThreshold / report.maxTokens) * 100
      : null;

  const cacheRemainingMs =
    report.promptCacheExpiresAtMs !== null ? report.promptCacheExpiresAtMs - nowMs : null;

  const pctDisplay =
    report.usedPercent !== null
      ? report.usedPercent < 10
        ? `${report.usedPercent.toFixed(1)}%`
        : `${Math.round(report.usedPercent)}%`
      : report.usedTokens > 0
        ? formattedUsed
        : "0%";

  const showCompactBtn = Boolean(actions.onCompactContext) && !actions.compactUnavailable;
  const showFreshBtn = Boolean(actions.onFreshSession);
  const showForkBtn = Boolean(actions.onForkLatest);

  return (
    <div className="flex w-[340px] max-w-[calc(100vw-2rem)] flex-col text-xs select-none">
      {/* 1. Header + Overall Context Gauge */}
      <div className="flex flex-col gap-2.5 p-3.5 pb-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-1.5">
            <span
              aria-hidden="true"
              className="size-2 shrink-0 rounded-full"
              style={{ backgroundColor: accentColor }}
            />
            <span className="font-semibold text-foreground">上下文透视</span>
            {report.modelName ? (
              <span className="max-w-[140px] truncate rounded-md bg-foreground/[0.06] px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground">
                {report.modelName}
              </span>
            ) : null}
          </div>
          <span
            className="text-sm font-semibold tabular-nums"
            style={{ color: report.usedPercent !== null && report.usedPercent >= 75 ? accentColor : undefined }}
          >
            {pctDisplay}
          </span>
        </div>

        {/* Visual Gauge Bar */}
        <div className="flex flex-col gap-1.5">
          <div className="relative h-2 w-full overflow-visible rounded-full bg-foreground/[0.09]">
            <div
              className="h-full rounded-full transition-[width,background-color] duration-300 ease-out"
              style={{
                width:
                  report.usedPercent !== null
                    ? `max(${report.usedPercent}%, ${report.usedTokens > 0 ? "4px" : "0px"})`
                    : "0px",
                backgroundColor: accentColor,
              }}
            />
            {compactTickPct !== null ? (
              <span
                title={`自动压缩阈值：${formatContextWindowTokens(report.autoCompactThreshold, locale)}`}
                className="absolute -top-0.5 h-3 w-0.5 -translate-x-1/2 rounded-full bg-warning"
                style={{ left: `clamp(2px, ${compactTickPct}%, calc(100% - 2px))` }}
              />
            ) : null}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5 text-[11px] text-muted-foreground tabular-nums">
            <span>
              已用 <strong className="font-medium text-foreground/90">{formattedUsed}</strong>
              {formattedMax ? ` / ${formattedMax}` : " tokens"}
            </span>
            {formattedRemaining !== null ? (
              <span>
                剩余 <strong className="font-medium text-foreground/90">{formattedRemaining}</strong>
              </span>
            ) : null}
          </div>

          {report.tokensUntilCompact !== null && report.autoCompactThreshold !== null ? (
            <div className="flex items-center justify-between text-[10px] text-muted-foreground/85 tabular-nums">
              <span>
                自动压缩阈值 {formatContextWindowTokens(report.autoCompactThreshold, locale)}
              </span>
              <span className={cn(report.tokensUntilCompact <= 20_000 && "text-warning-foreground")}>
                {report.tokensUntilCompact > 0
                  ? `距自动压缩还剩 ${formatContextWindowTokens(report.tokensUntilCompact, locale)}`
                  : "已达自动压缩阈值"}
              </span>
            </div>
          ) : null}
        </div>
      </div>

      {/* 2. Exact Token & Cache Efficiency Grid */}
      <div className="border-t border-border/50 px-3.5 py-2.5">
        <div className="grid grid-cols-2 gap-2">
          {/* Input */}
          <div className="flex flex-col gap-0.5 rounded-lg bg-foreground/[0.03] px-2.5 py-1.5">
            <span className="text-[10px] text-muted-foreground">最新输入 (Input)</span>
            <span className="font-medium text-foreground tabular-nums">
              {report.inputTokens !== null ? report.inputTokens.toLocaleString(locale) : "--"}
            </span>
          </div>

          {/* Cache Hit */}
          <div className="flex flex-col gap-0.5 rounded-lg bg-foreground/[0.03] px-2.5 py-1.5">
            <div className="flex items-center justify-between gap-1">
              <span className="text-[10px] text-muted-foreground">缓存命中</span>
              {report.cacheHitRate !== null ? (
                <span className="rounded bg-emerald-500/15 px-1 py-px text-[10px] font-medium text-emerald-600 tabular-nums dark:text-emerald-400">
                  {Math.round(report.cacheHitRate)}%
                </span>
              ) : null}
            </div>
            <span className="font-medium text-foreground tabular-nums">
              {report.cachedInputTokens !== null
                ? report.cachedInputTokens.toLocaleString(locale)
                : "--"}
            </span>
            {report.cacheCreationTokens !== null && report.cacheCreationTokens > 0 ? (
              <span className="text-[10px] text-muted-foreground/80 tabular-nums">
                写入 {formatContextWindowTokens(report.cacheCreationTokens, locale)}
              </span>
            ) : null}
          </div>

          {/* Output */}
          <div className="flex flex-col gap-0.5 rounded-lg bg-foreground/[0.03] px-2.5 py-1.5">
            <span className="text-[10px] text-muted-foreground">最新输出 (Output)</span>
            <span className="font-medium text-foreground tabular-nums">
              {report.outputTokens !== null ? report.outputTokens.toLocaleString(locale) : "--"}
            </span>
            {report.reasoningOutputTokens !== null && report.reasoningOutputTokens > 0 ? (
              <span className="text-[10px] text-muted-foreground/80 tabular-nums">
                含思考 {formatContextWindowTokens(report.reasoningOutputTokens, locale)}
              </span>
            ) : null}
          </div>

          {/* Session Totals */}
          <div className="flex flex-col gap-0.5 rounded-lg bg-foreground/[0.03] px-2.5 py-1.5">
            <div className="flex items-center justify-between gap-1">
              <span className="text-[10px] text-muted-foreground">本会话累计</span>
              {report.cost ? (
                <span className="text-[10px] font-medium text-foreground/80 tabular-nums">
                  {formatCost(report.cost)}
                </span>
              ) : (
                <span className="text-[10px] text-muted-foreground/80 tabular-nums">
                  {report.sessionTotals.turnCount} 轮
                </span>
              )}
            </div>
            <span className="font-medium text-foreground tabular-nums">
              {report.sessionTotals.totalInputTokens > 0 ||
              report.sessionTotals.totalOutputTokens > 0
                ? `${formatContextWindowTokens(report.sessionTotals.totalInputTokens, locale)} 入 / ${formatContextWindowTokens(report.sessionTotals.totalOutputTokens, locale)} 出`
                : "--"}
            </span>
          </div>
        </div>

        {/* Prompt Cache TTL Countdown Banner */}
        {cacheRemainingMs !== null ? (
          <div
            className={cn(
              "mt-2 flex items-center justify-between rounded-md px-2 py-1 text-[11px] tabular-nums",
              cacheRemainingMs > 0
                ? "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                : "bg-foreground/[0.04] text-muted-foreground",
            )}
          >
            <span className="inline-flex items-center gap-1.5">
              <ClockIcon className="size-3 shrink-0" />
              {cacheRemainingMs > 0 ? "Prompt 缓存保鲜中" : "Prompt 缓存已过期"}
            </span>
            <span className="font-medium">
              {cacheRemainingMs > 0 ? `剩 ${formatCountdown(cacheRemainingMs)}` : "下次请求重建"}
            </span>
          </div>
        ) : null}
      </div>

      {/* 3. Context Composition Breakdown Bar */}
      {report.breakdown.length > 0 ? (
        <div className="flex flex-col gap-2 border-t border-border/50 px-3.5 py-2.5">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-medium text-foreground/90">上下文构成估算</span>
            {report.compaction.count > 0 ? (
              <span className="inline-flex items-center gap-1 text-[10px] text-muted-foreground tabular-nums">
                <SparklesIcon className="size-2.5" />
                已压缩 {report.compaction.count} 次
                {report.compaction.lastSavedPercent !== null
                  ? ` (-${report.compaction.lastSavedPercent}%)`
                  : ""}
              </span>
            ) : null}
          </div>

          {/* Multi-segment stacked bar */}
          <div className="flex h-1.5 w-full overflow-hidden rounded-full bg-foreground/[0.08]">
            {report.breakdown.map((seg) => (
              <div
                key={seg.id}
                title={`${seg.label}: ~${formatContextWindowTokens(seg.tokens, locale)} (${Math.round(seg.percent)}%)`}
                style={{
                  width: `${seg.percent}%`,
                  minWidth: "2px",
                  backgroundColor: seg.color,
                }}
                className="h-full transition-[width] duration-300 first:rounded-s-full last:rounded-e-full"
              />
            ))}
          </div>

          {/* Compact Legend */}
          <div className="grid grid-cols-1 gap-1">
            {report.breakdown.map((seg) => (
              <div
                key={seg.id}
                className="flex items-center justify-between gap-2 text-[11px] leading-tight"
              >
                <span className="flex min-w-0 items-center gap-1.5 text-muted-foreground">
                  <span
                    aria-hidden="true"
                    className="size-2 shrink-0 rounded-[2px]"
                    style={{ backgroundColor: seg.color }}
                  />
                  <span className="truncate">{seg.label}</span>
                  {seg.meta ? (
                    <span className="shrink-0 rounded bg-foreground/[0.06] px-1 text-[10px] text-muted-foreground/85 tabular-nums">
                      {seg.meta}
                    </span>
                  ) : null}
                </span>
                <span className="shrink-0 font-medium text-foreground/85 tabular-nums">
                  ~{formatContextWindowTokens(seg.tokens, locale)}
                  <span className="ms-1 text-[10px] font-normal text-muted-foreground">
                    {Math.round(seg.percent)}%
                  </span>
                </span>
              </div>
            ))}
          </div>

          {report.compaction.count > 0 &&
          report.compaction.lastBefore !== null &&
          report.compaction.lastAfter !== null ? (
            <div className="text-[10px] text-muted-foreground/80 tabular-nums">
              最近压缩：{formatContextWindowTokens(report.compaction.lastBefore, locale)} →{" "}
              {formatContextWindowTokens(report.compaction.lastAfter, locale)}
            </div>
          ) : null}
        </div>
      ) : null}

      {/* 4. Quick Actions Footer */}
      <div className="flex flex-wrap items-center gap-1.5 border-t border-border/50 bg-foreground/[0.02] px-3 py-2">
        {showCompactBtn ? (
          <button
            type="button"
            disabled={actions.compactDisabled}
            onClick={() => {
              onClose();
              actions.onCompactContext?.();
            }}
            className={cn(
              "inline-flex h-6 items-center gap-1 rounded-md border border-border/70 bg-background/70 px-2 text-[11px] font-medium text-foreground/90 transition-colors",
              "hover:bg-foreground/[0.07] disabled:cursor-not-allowed disabled:opacity-45",
            )}
            title={actions.compactDisabled ? "当前会话运行中或不可压缩" : "执行 /compact 压缩上下文"}
          >
            <Minimize2Icon className="size-3" />
            压缩
          </button>
        ) : null}

        {showFreshBtn ? (
          <button
            type="button"
            onClick={() => {
              onClose();
              actions.onFreshSession?.();
            }}
            className="inline-flex h-6 items-center gap-1 rounded-md border border-border/70 bg-background/70 px-2 text-[11px] font-medium text-foreground/90 transition-colors hover:bg-foreground/[0.07]"
            title="开启全新上下文 (/clear)"
          >
            <RotateCcwIcon className="size-3" />
            清空重开
          </button>
        ) : null}

        {showForkBtn ? (
          <button
            type="button"
            onClick={() => {
              onClose();
              void actions.onForkLatest?.(() => true);
            }}
            className="inline-flex h-6 items-center gap-1 rounded-md border border-border/70 bg-background/70 px-2 text-[11px] font-medium text-foreground/90 transition-colors hover:bg-foreground/[0.07]"
            title="从此处分叉一个新会话"
          >
            <GitForkIcon className="size-3" />
            分叉
          </button>
        ) : null}

        <Link
          to="/usage"
          onClick={() => {
            openUsagePage();
            onClose();
          }}
          className="ms-auto inline-flex h-6 items-center gap-0.5 rounded-md px-1.5 text-[11px] font-medium text-muted-foreground transition-colors hover:bg-foreground/[0.06] hover:text-foreground"
        >
          完整用量
          <ArrowUpRightIcon className="size-3" />
        </Link>
      </div>
    </div>
  );
}
