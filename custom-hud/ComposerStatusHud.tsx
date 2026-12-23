import type { ContextWindowSnapshot } from "@t3tools/client-runtime/state/context-window";
import type {
  EnvironmentId,
  ProviderInstanceId,
  ThreadId,
  UsageLimitSourceSnapshots,
} from "@t3tools/contracts";
import { GaugeIcon } from "lucide-react";

import { cn } from "../../lib/utils";
import { Tooltip, TooltipPopup, TooltipTrigger } from "../ui/tooltip";
import type { ContextInspectorActions } from "./ContextInspectorPopover";
import { ContextRing } from "./ContextRing";
import { QuotaBars } from "./QuotaBars";
import { useLiveTps, type TpsSnapshot } from "./useLiveTps";

export interface ComposerStatusHudProps {
  readonly environmentId: EnvironmentId;
  readonly threadId: ThreadId | null;
  readonly providerInstanceId: ProviderInstanceId | null;
  readonly model: string | null;
  readonly sources: UsageLimitSourceSnapshots;
  readonly contextWindow: ContextWindowSnapshot | null;
  readonly cwd: string | null;
  readonly contextActions?: ContextInspectorActions;
}

function formatTpsValue(tps: number): string {
  if (tps >= 100) return `${Math.round(tps)}`;
  return tps.toFixed(1);
}

function formatDurationSec(ms: number): string {
  if (ms < 1000) return `${Math.round(ms)}ms`;
  return `${(ms / 1000).toFixed(1)}s`;
}

function TpsBadge({ snapshot }: { readonly snapshot: TpsSnapshot }) {
  const hasValue = snapshot.tps !== null;
  const label = hasValue
    ? `${formatTpsValue(snapshot.tps!)} tok/s`
    : snapshot.isWaitingFirstToken
      ? "… tok/s"
      : "-- tok/s";

  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <div
            tabIndex={0}
            aria-label={hasValue ? `生成速度 ${label}` : "暂无生成速度"}
            className={cn(
              "group/tps inline-flex h-6 cursor-default items-center gap-1.5 rounded-md px-1.5 text-[11px] leading-none tabular-nums transition-colors outline-none",
              "hover:bg-foreground/[0.05] focus-visible:ring-1 focus-visible:ring-ring",
              snapshot.isStreaming
                ? "text-foreground/90"
                : hasValue
                  ? "text-muted-foreground hover:text-foreground"
                  : "text-muted-foreground/55",
            )}
          />
        }
      >
        <span className="relative flex size-2 items-center justify-center" aria-hidden="true">
          {snapshot.isStreaming ? (
            <>
              <span className="absolute inline-flex size-full animate-ping rounded-full bg-emerald-500/60" />
              <span className="relative inline-flex size-1.5 rounded-full bg-emerald-500" />
            </>
          ) : snapshot.isToolPaused ? (
            <span className="relative inline-flex size-1.5 rounded-full bg-amber-500/80" />
          ) : (
            <GaugeIcon className="size-3 text-muted-foreground/75" />
          )}
        </span>
        <span className="font-medium whitespace-nowrap">{label}</span>
      </TooltipTrigger>
      <TooltipPopup side="top" sideOffset={8}>
        <div className="flex flex-col gap-0.5 text-xs">
          <span className="font-medium text-foreground">
            {snapshot.isStreaming
              ? "实时解码速度（纯输出，已剔除工具耗时）"
              : snapshot.isToolPaused
                ? "工具执行中 · 保留上段解码速度"
                : hasValue
                  ? `本轮解码速度 · ${label}`
                  : "等待本会话生成输出"}
          </span>
          {snapshot.outputTokens !== null ? (
            <span className="text-muted-foreground tabular-nums">
              {snapshot.source === "reported" ? "精确输出" : "估算输出"}：{snapshot.outputTokens.toLocaleString()} tokens
            </span>
          ) : null}
          {snapshot.activeDecodeMs !== null ? (
            <span className="text-muted-foreground tabular-nums">
              纯生成耗时：{formatDurationSec(snapshot.activeDecodeMs)}
            </span>
          ) : null}
          {snapshot.ttftMs !== null ? (
            <span className="text-muted-foreground tabular-nums">
              首字延迟 (TTFT)：{formatDurationSec(snapshot.ttftMs)}
            </span>
          ) : null}
        </div>
      </TooltipPopup>
    </Tooltip>
  );
}

export function ComposerStatusHud({
  environmentId,
  threadId,
  providerInstanceId,
  model,
  sources,
  contextWindow,
  cwd,
  contextActions,
}: ComposerStatusHudProps) {
  const tpsSnapshot = useLiveTps(environmentId, threadId);

  return (
    <div
      data-custom-composer-hud="true"
      className={cn(
        "@container flex min-w-0 flex-1 items-center justify-center overflow-hidden px-1 select-none @[520px]:px-3",
      )}
    >
      <div className="flex w-full max-w-[780px] min-w-0 items-center justify-evenly gap-1 @[520px]:gap-2">
        {/* 1. Live Decode TPS */}
        <TpsBadge snapshot={tpsSnapshot} />

        <span aria-hidden="true" className="h-2.5 w-px shrink-0 bg-border/50" />

        {/* 2. 5h & Weekly Quota Bars (spread evenly + stretch smoothly when expanded) */}
        <QuotaBars
          environmentId={environmentId}
          providerInstanceId={providerInstanceId}
          model={model}
          sources={sources}
          cwd={cwd}
        />

        <span aria-hidden="true" className="h-2.5 w-px shrink-0 bg-border/50" />

        {/* 3. Context Ring (Green -> Blue -> Red) + Clickable Context Inspector Popover */}
        <ContextRing
          environmentId={environmentId}
          threadId={threadId}
          usage={contextWindow}
          model={model}
          actions={contextActions ?? {}}
        />
      </div>
    </div>
  );
}
