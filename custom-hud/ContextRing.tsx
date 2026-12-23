import type { ContextWindowSnapshot } from "@t3tools/client-runtime/state/context-window";
import type { EnvironmentId, ThreadId } from "@t3tools/contracts";
import { useGT } from "gt-react";
import { useState } from "react";

import { useFormattingLocale } from "../../i18n/I18nProvider";
import { formatContextWindowTokens } from "../../lib/contextWindow";
import { cn } from "../../lib/utils";
import { Popover, PopoverPopup, PopoverTrigger } from "../ui/popover";
import { Tooltip, TooltipPopup, TooltipTrigger } from "../ui/tooltip";
import {
  ContextInspectorContent,
  type ContextInspectorActions,
} from "./ContextInspectorPopover";

const RING_SIZE = 15;
const RING_STROKE = 2.2;
const RING_RADIUS = (RING_SIZE - RING_STROKE) / 2;
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;

/**
 * Smooth multi-stop HSL interpolation along Green -> Blue -> Red:
 *   0%  -> Emerald Green  hsl(152, 72%, 43%)
 *  25%  -> Teal / Cyan    hsl(184, 76%, 44%)
 *  50%  -> Crisp Blue     hsl(217, 88%, 55%)
 *  78%  -> Magenta-Rose   hsl(328, 82%, 55%)
 * 100%  -> Alert Red      hsl(358, 85%, 55%)
 */
const COLOR_STOPS: ReadonlyArray<{ pct: number; h: number; s: number; l: number }> = [
  { pct: 0, h: 152, s: 72, l: 43 },
  { pct: 25, h: 184, s: 76, l: 44 },
  { pct: 50, h: 217, s: 88, l: 55 },
  { pct: 78, h: 328, s: 82, l: 55 },
  { pct: 100, h: 358, s: 85, l: 55 },
];

export function interpolateContextColor(pct: number): string {
  const clamped = Math.max(0, Math.min(100, pct));
  for (let i = 0; i < COLOR_STOPS.length - 1; i += 1) {
    const start = COLOR_STOPS[i]!;
    const end = COLOR_STOPS[i + 1]!;
    if (clamped <= end.pct) {
      const t = (clamped - start.pct) / (end.pct - start.pct);
      const h = start.h + (end.h - start.h) * t;
      const s = start.s + (end.s - start.s) * t;
      const l = start.l + (end.l - start.l) * t;
      return `hsl(${h.toFixed(1)} ${s.toFixed(1)}% ${l.toFixed(1)}%)`;
    }
  }
  const last = COLOR_STOPS[COLOR_STOPS.length - 1]!;
  return `hsl(${last.h} ${last.s}% ${last.l}%)`;
}

export function ContextRing({
  environmentId,
  threadId,
  usage,
  model,
  actions,
}: {
  readonly environmentId: EnvironmentId;
  readonly threadId: ThreadId | null;
  readonly usage: ContextWindowSnapshot | null;
  readonly model: string | null;
  readonly actions: ContextInspectorActions;
}) {
  const gt = useGT();
  const locale = useFormattingLocale();
  const [open, setOpen] = useState(false);

  const maxTokens = usage?.maxTokens != null && usage.maxTokens > 0 ? usage.maxTokens : null;
  const usedTokens = usage?.usedTokens ?? 0;
  const pct =
    usage != null && maxTokens !== null && usage.usedPercentage !== null
      ? Math.max(0, Math.min(100, usage.usedPercentage))
      : null;
  const roundedPct = pct !== null ? Math.round(pct) : null;

  const threshold = usage?.autoCompactThreshold ?? null;
  const thresholdAngle =
    maxTokens !== null && threshold !== null && threshold > 0 && threshold < maxTokens
      ? (threshold / maxTokens) * 360
      : null;

  const activeColor = interpolateContextColor(pct ?? 0);
  const strokeOffset =
    pct !== null ? RING_CIRCUMFERENCE * (1 - pct / 100) : RING_CIRCUMFERENCE;

  const formattedUsed = formatContextWindowTokens(usedTokens, locale);

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <Tooltip disabled={open}>
        <TooltipTrigger
          render={
            <PopoverTrigger
              render={
                <button
                  type="button"
                  aria-label={
                    roundedPct !== null
                      ? gt`Context: ${{ used: roundedPct }}% used`
                      : gt`Context: ${{ usedTokens: formattedUsed }} tokens`
                  }
                  className={cn(
                    "group/ctx inline-flex h-6 shrink-0 cursor-pointer items-center gap-1.5 rounded-md px-1.5 text-[11px] leading-none tabular-nums transition-colors outline-none",
                    "hover:bg-foreground/[0.06] data-popup-open:bg-foreground/[0.09] focus-visible:ring-1 focus-visible:ring-ring",
                    roundedPct !== null && roundedPct >= 80
                      ? "text-error-foreground"
                      : "text-muted-foreground hover:text-foreground data-popup-open:text-foreground",
                  )}
                />
              }
            />
          }
        >
          <svg
            width={RING_SIZE}
            height={RING_SIZE}
            viewBox={`0 0 ${RING_SIZE} ${RING_SIZE}`}
            className="shrink-0 -rotate-90 overflow-visible"
            aria-hidden="true"
          >
            {/* Subtle Track */}
            <circle
              cx={RING_SIZE / 2}
              cy={RING_SIZE / 2}
              r={RING_RADIUS}
              fill="none"
              strokeWidth={RING_STROKE}
              className="stroke-foreground/15"
            />
            {/* Smooth Green -> Blue -> Red Progress Arc */}
            <circle
              cx={RING_SIZE / 2}
              cy={RING_SIZE / 2}
              r={RING_RADIUS}
              fill="none"
              stroke={activeColor}
              strokeWidth={RING_STROKE}
              strokeLinecap="round"
              strokeDasharray={RING_CIRCUMFERENCE}
              strokeDashoffset={strokeOffset}
              className="transition-[stroke-dashoffset,stroke] duration-300 ease-out"
            />
            {/* Optional auto-compact threshold tick */}
            {thresholdAngle !== null ? (
              <line
                x1={RING_SIZE / 2 + RING_RADIUS - 1.5}
                y1={RING_SIZE / 2}
                x2={RING_SIZE / 2 + RING_RADIUS + 1.5}
                y2={RING_SIZE / 2}
                strokeWidth={1.2}
                transform={`rotate(${thresholdAngle} ${RING_SIZE / 2} ${RING_SIZE / 2})`}
                className="stroke-foreground/55"
              />
            ) : null}
          </svg>
          <span className="font-medium whitespace-nowrap">
            {roundedPct !== null ? `${roundedPct}%` : usedTokens > 0 ? formattedUsed : "0%"}
          </span>
        </TooltipTrigger>
        <TooltipPopup side="top" sideOffset={8}>
          <span className="text-xs">
            {roundedPct !== null
              ? `上下文 ${roundedPct}% · 点击查看透视详情`
              : usedTokens > 0
                ? `上下文 ${formattedUsed} · 点击查看透视详情`
                : "点击查看上下文详情"}
          </span>
        </TooltipPopup>
      </Tooltip>

      <PopoverPopup side="top" align="end" sideOffset={10} padding="none">
        {open ? (
          <ContextInspectorContent
            environmentId={environmentId}
            threadId={threadId}
            usage={usage}
            model={model}
            accentColor={activeColor}
            actions={actions}
            onClose={() => setOpen(false)}
          />
        ) : null}
      </PopoverPopup>
    </Popover>
  );
}
