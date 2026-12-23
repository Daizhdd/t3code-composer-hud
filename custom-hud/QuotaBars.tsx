import { useAtomValue } from "@effect/atom-react";
import type {
  EnvironmentId,
  ProviderInstanceId,
  ServerProviderUsageWindow,
  UsageLimitSourceSnapshots,
} from "@t3tools/contracts";
import type { TimestampFormat } from "@t3tools/contracts/settings";
import { resolveProvidersForCwd } from "@t3tools/client-runtime/providerSkills";
import {
  type LimitPace,
  type LimitPoolWindow,
  paceOf,
  paceRemainingPercent,
  remainingPercent,
  usageLimitDisplayPercent,
} from "@t3tools/shared/usageLimits";
import { formatDuration, limitsNotice } from "@t3tools/shared/usageLimitsCopy";
import { Link } from "@tanstack/react-router";
import { msg, useMessages } from "gt-react";
import { TrendingUpIcon } from "lucide-react";

import { useNowMinute } from "../../hooks/useNowMinute";
import { useClientSettings, usePrimarySettings } from "../../hooks/useSettings";
import { EMPTY_SERVER_PROVIDERS, serverEnvironment } from "../../state/server";
import { cn } from "../../lib/utils";
import { formatUpcomingTimestamp } from "../../timestampFormat";
import { Tooltip, TooltipPopup, TooltipTrigger } from "../ui/tooltip";
import {
  nextPoolReset,
  resolveThreadDetailsLimits,
  resolveThreadHttpQuotas,
} from "../chat/ThreadDetailsUsage.logic";
import { readUsagePagePreferences, saveUsagePagePreferences } from "../usage/usagePagePreferences";

const PACE_LABEL: Record<LimitPace, string> = {
  ahead: msg("Ahead of pace"),
  on: msg("On pace"),
  under: msg("Under pace"),
};

type QuotaWindow = ServerProviderUsageWindow | LimitPoolWindow;

interface QuotaBarItem {
  readonly key: string;
  readonly shortLabel: string;
  readonly fullLabel: string;
  readonly displayedPercent: number;
  readonly remainingPercent: number;
  readonly fillPercent: number;
  readonly tickPercent: number | null;
  readonly tone: "error" | "warning" | "normal";
  readonly ahead: boolean;
  readonly resetText: string | null;
  readonly paceText: string | null;
  readonly accounts: number;
}

function openUsageLimits() {
  saveUsagePagePreferences({ ...readUsagePagePreferences(), metric: "limits" });
}

function isFiveHourWindow(window: QuotaWindow): boolean {
  if (window.kind === "session") return true;
  if ("windowDurationMins" in window && window.windowDurationMins === 300) return true;
  const id = window.id.toLowerCase();
  const label = window.label.toLowerCase();
  return (
    id.includes("five_hour") ||
    id.includes("5h") ||
    id === "primary" ||
    label.includes("5h") ||
    label.includes("5-hour") ||
    label.includes("5 hour")
  );
}

function isGeneralWeeklyWindow(window: QuotaWindow, driver: string | undefined): boolean {
  if (window.kind !== "weekly") return false;
  if (driver === "claudeAgent") {
    return window.id === "seven_day";
  }
  return true;
}

function compactWindowLabel(window: QuotaWindow, role: "5h" | "weekly" | "other"): string {
  if (role === "5h") return "5h";
  if (role === "weekly") return "7d";
  const label = window.label.trim();
  if (/5\s*-?\s*h/i.test(label)) return "5h";
  if (/7\s*-?\s*d|week/i.test(label)) return "7d";
  if (/month|30\s*d/i.test(label)) return "30d";
  return label.length <= 6 ? label : `${label.slice(0, 5)}…`;
}

function buildQuotaBarItem(
  window: QuotaWindow,
  role: "5h" | "weekly" | "other",
  now: number,
  showUsed: boolean,
  timestampFormat: TimestampFormat,
  m: ReturnType<typeof useMessages>,
): QuotaBarItem {
  const pool = "members" in window ? window : null;
  const weeklyMembers =
    pool?.kind === "weekly" && pool.columns.length > 1
      ? pool.columns.filter((column) => column.window !== null)
      : null;

  let left = pool ? pool.remainingPercent : remainingPercent(window);
  if (weeklyMembers && weeklyMembers.length > 0) {
    const used = weeklyMembers.reduce((sum, member) => sum + member.window.usedPercent, 0);
    left = Math.round(100 - used / weeklyMembers.length);
  }
  left = Math.max(0, Math.min(100, Math.round(left)));

  const displayedPercent = usageLimitDisplayPercent(left, showUsed);
  const pace = pool ? pool.pace : paceOf(window, now);
  const timeLeft = pool ? pool.paceRemainingPercent : paceRemainingPercent(window, now);
  const next = pool ? nextPoolReset(pool, now) : null;
  const untilReset = pool ? (next ? paceRemainingPercent(next.member.window, now) : null) : timeLeft;
  const ahead =
    pace === "ahead" && left > 0 && untilReset !== null && left < untilReset && untilReset < 100;

  const tone: "error" | "warning" | "normal" =
    left <= 10 ? "error" : left <= 20 || ahead ? "warning" : "normal";

  const tickPercent = timeLeft === null ? null : usageLimitDisplayPercent(timeLeft, showUsed);

  const resetsAt = pool ? next?.member.window.resetsAt : window.resetsAt;
  const resetAtMs = resetsAt ? Date.parse(resetsAt) : Number.NaN;
  let resetText: string | null = null;
  if (resetsAt && Number.isFinite(resetAtMs) && resetAtMs > now) {
    const duration = formatDuration(resetAtMs - now, m);
    const time = formatUpcomingTimestamp(resetsAt, timestampFormat, now, undefined, m);
    resetText = `${duration}后重置 · ${time}`;
  }

  const paceText =
    pace && timeLeft !== null ? `${m(PACE_LABEL[pace])} · 窗口剩余 ${timeLeft}%` : null;

  return {
    key: `${window.kind}:${window.id}`,
    shortLabel: compactWindowLabel(window, role),
    fullLabel: window.label,
    displayedPercent,
    remainingPercent: left,
    fillPercent: Math.max(0, Math.min(100, displayedPercent)),
    tickPercent,
    tone,
    ahead,
    resetText,
    paceText,
    accounts: pool?.members.length ?? 1,
  };
}

export function QuotaBars({
  environmentId,
  providerInstanceId,
  model,
  sources,
  cwd,
}: {
  readonly environmentId: EnvironmentId;
  readonly providerInstanceId: ProviderInstanceId | null;
  readonly model: string | null;
  readonly sources: UsageLimitSourceSnapshots;
  readonly cwd: string | null;
}) {
  const m = useMessages();
  const providers = resolveProvidersForCwd(
    useAtomValue(serverEnvironment.providersValueAtom(environmentId)) ?? EMPTY_SERVER_PROVIDERS,
    cwd,
  );
  const showUsed = useClientSettings((settings) => settings.usageLimitsShowUsed);
  const timestampFormat = usePrimarySettings((settings) => settings.timestampFormat);
  const nowMinute = useNowMinute();
  const now = Date.parse(`${nowMinute}:00Z`);

  const resolved = resolveThreadDetailsLimits(providerInstanceId, model, providers, sources, now);
  const httpQuotas = resolveThreadHttpQuotas(providerInstanceId, sources);
  const provider = providers.find((entry) => entry.instanceId === providerInstanceId);

  const limits = resolved?.kind === "instance" ? resolved.limits : undefined;
  const notice = limits ? limitsNotice(limits, m) : null;
  const rawWindows: QuotaWindow[] = [
    ...(resolved?.kind === "pool" ? resolved.windows : notice ? [] : (limits?.windows ?? [])),
    ...httpQuotas.map((quota) => quota.window),
  ];

  if (rawWindows.length === 0) return null;

  // Prefer the 5h (session) window + general weekly window; fall back to first two windows if absent.
  const fiveHourWindow = rawWindows.find(isFiveHourWindow) ?? null;
  const weeklyWindow =
    rawWindows.find(
      (window) => window !== fiveHourWindow && isGeneralWeeklyWindow(window, provider?.driver),
    ) ??
    rawWindows.find((window) => window !== fiveHourWindow && window.kind === "weekly") ??
    null;

  const selected: Array<{ window: QuotaWindow; role: "5h" | "weekly" | "other" }> = [];
  if (fiveHourWindow) selected.push({ window: fiveHourWindow, role: "5h" });
  if (weeklyWindow) selected.push({ window: weeklyWindow, role: "weekly" });
  if (selected.length === 0) {
    for (const window of rawWindows.slice(0, 2)) {
      selected.push({ window, role: "other" });
    }
  }

  const items = selected.map(({ window, role }) =>
    buildQuotaBarItem(window, role, now, showUsed, timestampFormat, m),
  );

  return (
    <>
      {items.map((item, index) => {
        const barFillClass =
          item.tone === "error"
            ? "bg-error"
            : item.tone === "warning"
              ? "bg-warning"
              : "bg-foreground/65";

        const valueColorClass =
          item.tone === "error"
            ? "text-error-foreground"
            : item.tone === "warning"
              ? "text-warning-foreground"
              : "text-foreground/80";

        return (
          <div key={item.key} className="contents">
            {index > 0 ? (
              <span aria-hidden="true" className="hidden h-2.5 w-px shrink-0 bg-border/45 @[460px]:inline-block" />
            ) : null}
            <Tooltip>
              <TooltipTrigger
                render={
                  <Link
                    to="/usage"
                    onClick={openUsageLimits}
                    aria-label={`${item.fullLabel}: ${item.displayedPercent}% ${showUsed ? "已用" : "剩余"}`}
                    className={cn(
                      "group/quota inline-flex h-6 shrink-0 items-center gap-1.5 rounded-md px-1.5 text-[11px] leading-none tabular-nums transition-colors outline-none",
                      "hover:bg-foreground/[0.05] focus-visible:ring-1 focus-visible:ring-ring",
                    )}
                  />
                }
              >
                <span className="text-muted-foreground group-hover/quota:text-foreground transition-colors whitespace-nowrap">
                  {item.shortLabel}
                </span>
                <span
                  aria-hidden="true"
                  className="relative h-[4px] w-9 overflow-visible rounded-full bg-foreground/[0.12] transition-[width] duration-200 @[420px]:w-12 @[560px]:w-18 @[700px]:w-24"
                >
                  {item.fillPercent > 0 ? (
                    <span
                      className={cn(
                        "absolute inset-y-0 start-0 rounded-full transition-[width] duration-300 ease-out",
                        barFillClass,
                      )}
                      style={{ width: `max(${item.fillPercent}%, 3px)` }}
                    />
                  ) : null}
                  {item.tickPercent !== null ? (
                    <span
                      className="absolute -top-[2px] h-[8px] w-px -translate-x-1/2 bg-foreground/50"
                      style={{ left: `clamp(1px, ${item.tickPercent}%, calc(100% - 1px))` }}
                    />
                  ) : null}
                </span>
                <span className={cn("inline-flex items-center gap-0.5 font-medium whitespace-nowrap", valueColorClass)}>
                  {item.ahead ? <TrendingUpIcon className="size-2.5 shrink-0" aria-hidden="true" /> : null}
                  {item.displayedPercent}%
                </span>
              </TooltipTrigger>
              <TooltipPopup side="top" sideOffset={8}>
                <div className="flex flex-col gap-0.5 text-xs">
                  <span className="font-medium text-foreground">
                    {item.fullLabel} · {showUsed ? `已用 ${item.displayedPercent}%` : `剩余 ${item.remainingPercent}%`}
                    {item.accounts > 1 ? `（${item.accounts} 个账号池）` : ""}
                  </span>
                  {item.paceText ? <span className="text-muted-foreground">{item.paceText}</span> : null}
                  {item.resetText ? <span className="text-muted-foreground">{item.resetText}</span> : null}
                  <span className="text-muted-foreground/75">点击查看完整用量</span>
                </div>
              </TooltipPopup>
            </Tooltip>
          </div>
        );
      })}
    </>
  );
}
