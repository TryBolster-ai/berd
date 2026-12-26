import { RefreshCw } from "lucide-react";
import { useTranslation } from "react-i18next";
import {
  formatResetCountdown,
  type SubscriptionUsageSnapshot,
} from "@/features/chat/lib/subscriptionUsage";
import { cn } from "@/shared/lib/cn";

export function quotaStatusColorClass(remainingPercent: number): string {
  if (remainingPercent <= 10) return "text-destructive";
  if (remainingPercent <= 30) return "text-warning";
  return "text-success";
}

export function QuotaMiniRing({
  percent,
  size = 14,
}: {
  percent: number;
  size?: number;
}) {
  const strokeWidth = 2;
  const radius = (size - strokeWidth) / 2;
  const circumference = 2 * Math.PI * radius;
  const clamped = Math.max(0, Math.min(100, percent));
  const dashOffset = circumference * (1 - clamped / 100);

  return (
    <svg
      width={size}
      height={size}
      viewBox={`0 0 ${size} ${size}`}
      aria-hidden="true"
      className={cn("shrink-0 -rotate-90", quotaStatusColorClass(clamped))}
    >
      <circle
        cx={size / 2}
        cy={size / 2}
        r={radius}
        fill="none"
        stroke="currentColor"
        strokeOpacity={0.2}
        strokeWidth={strokeWidth}
      />
      <circle
        cx={size / 2}
        cy={size / 2}
        r={radius}
        fill="none"
        stroke="currentColor"
        strokeWidth={strokeWidth}
        strokeLinecap="round"
        strokeDasharray={circumference}
        strokeDashoffset={dashOffset}
      />
    </svg>
  );
}

export function SubscriptionUsageSection({
  usage,
  loading,
  onRefresh,
  className,
}: {
  usage: SubscriptionUsageSnapshot | null;
  loading?: boolean;
  onRefresh?: () => void;
  className?: string;
}) {
  const { t } = useTranslation("chat");

  return (
    <div className={cn("space-y-2.5", className)}>
      <div className="flex items-center justify-between gap-2">
        <div className="min-w-0">
          <div className="truncate text-sm font-semibold text-foreground">
            {t("toolbar.subscriptionUsage")}
          </div>
          {usage?.planLabel ? (
            <div className="truncate text-[11px] text-muted-foreground">
              {usage.planLabel}
            </div>
          ) : null}
        </div>
        {onRefresh ? (
          <button
            type="button"
            onClick={onRefresh}
            disabled={loading}
            aria-label={t("toolbar.subscriptionRefresh")}
            title={t("toolbar.subscriptionRefresh")}
            className="inline-flex size-6 shrink-0 items-center justify-center rounded-sm text-muted-foreground transition-colors hover:bg-accent hover:text-foreground disabled:opacity-50"
          >
            <RefreshCw className={cn("size-3.5", loading && "animate-spin")} />
          </button>
        ) : null}
      </div>

      {usage && usage.groups.length > 0 ? (
        <div className="space-y-3">
          {usage.groups.map((group) => (
            <div key={group.name} className="space-y-1.5">
              <div className="text-xs font-semibold text-foreground">
                {group.name}
              </div>
              <div className="space-y-1.5">
                {group.buckets.map((bucket) => {
                  const resetIn = formatResetCountdown(bucket.resetsAt);
                  return (
                    <div
                      key={bucket.id}
                      className="flex items-start justify-between gap-3 text-xs"
                    >
                      <div className="min-w-0">
                        <div className="truncate text-muted-foreground">
                          {bucket.label}
                        </div>
                        {resetIn ? (
                          <div className="truncate text-[11px] text-muted-foreground/80">
                            {t("toolbar.subscriptionResetsIn", {
                              time: resetIn,
                            })}
                          </div>
                        ) : null}
                      </div>
                      <div className="flex shrink-0 items-center gap-1.5 pt-0.5 tabular-nums text-foreground">
                        <span>
                          {t("toolbar.subscriptionPercentLeft", {
                            percent: bucket.remainingPercent,
                          })}
                        </span>
                        <QuotaMiniRing percent={bucket.remainingPercent} />
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      ) : (
        <div className="text-xs text-muted-foreground">
          {loading ? t("toolbar.loading") : t("toolbar.subscriptionIncluded")}
        </div>
      )}
    </div>
  );
}
