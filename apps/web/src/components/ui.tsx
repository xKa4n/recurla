"use client";

import { useCallback, useEffect, useState, type ReactNode } from "react";
import { Check, Copy, ExternalLink, Loader2, X, type LucideIcon } from "lucide-react";
import { explorerAddressUrl, explorerTxUrl, formatTokenAmount, shortAddress } from "@recurla/shared";
import { PUBLIC_CLUSTER } from "@/components/providers";
import { useToast } from "@/components/toast";

export function cn(...parts: (string | false | null | undefined)[]): string {
  return parts.filter(Boolean).join(" ");
}

/* ------------------------------- Logo ------------------------------- */

/** Mark: an open outer ring with an inner arc — a recurring cycle. Gradient is reserved for the brand mark and the primary CTA. */
export function LogoMark({ size = 24 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <defs>
        <linearGradient id="recurla-grad" x1="2" y1="2" x2="22" y2="22" gradientUnits="userSpaceOnUse">
          <stop stopColor="#38B6FF" />
          <stop offset="1" stopColor="#14E09A" />
        </linearGradient>
      </defs>
      <path d="M12 2.75a9.25 9.25 0 1 1-8.66 5.94" fill="none" stroke="url(#recurla-grad)" strokeWidth="2.4" strokeLinecap="round" />
      <path d="M2.6 3.4v5.5h5.5" fill="none" stroke="url(#recurla-grad)" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M12 7.6a4.4 4.4 0 1 0 4.4 4.4" fill="none" stroke="#FFFFFF" strokeOpacity="0.95" strokeWidth="2" strokeLinecap="round" />
    </svg>
  );
}

export function Logo({ href = "/", subtitle, tone = "dark" }: { href?: string; subtitle?: string; tone?: "dark" | "light" }) {
  return (
    <a href={href} className="group inline-flex items-center gap-2">
      <LogoMark size={subtitle ? 25 : 27} />
      <span className="flex flex-col leading-none">
        <span className={cn("text-[18.5px] font-bold tracking-[-0.045em]", tone === "light" ? "text-white [text-shadow:0_1px_8px_rgba(4,56,128,0.35)]" : "text-ink")}>recurla</span>
        {subtitle ? (
          <span className={cn("mt-1 font-mono text-[9.5px] font-semibold tracking-[0.16em] uppercase", tone === "light" ? "text-white/75" : "text-faint")}>{subtitle}</span>
        ) : null}
      </span>
    </a>
  );
}

/* ------------------------------ Primitives ------------------------------ */

export function Spinner({ className, size = 16 }: { className?: string; size?: number }) {
  return <Loader2 size={size} className={cn("animate-spin", className)} />;
}

export function Skeleton({ className }: { className?: string }) {
  return <div className={cn("animate-pulse rounded-[12px] bg-elevated", className)} />;
}

export function CopyButton({ value, label, className }: { value: string; label?: string; className?: string }) {
  const [copied, setCopied] = useState(false);
  const toast = useToast();
  const copy = useCallback(async () => {
    try {
      await navigator.clipboard.writeText(value);
    } catch {
      const el = document.createElement("textarea");
      el.value = value;
      document.body.appendChild(el);
      el.select();
      document.execCommand("copy");
      document.body.removeChild(el);
    }
    setCopied(true);
    toast.success("Copied to clipboard");
    setTimeout(() => setCopied(false), 1500);
  }, [value, toast]);
  return (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation();
        void copy();
      }}
      className={cn(
        "inline-flex items-center gap-1.5 rounded-[8px] px-2 py-1 text-[12.5px] font-medium text-muted transition-colors hover:bg-elevated hover:text-ink",
        className,
      )}
      title="Copy"
    >
      {copied ? <Check size={14} className="text-success" /> : <Copy size={14} />}
      {label ? <span>{copied ? "Copied" : label}</span> : null}
    </button>
  );
}

export function AddressPill({ address, chars = 4, link = true, cluster = PUBLIC_CLUSTER }: { address: string; chars?: number; link?: boolean; cluster?: string }) {
  return (
    <span className="inline-flex items-center gap-1 rounded-[8px] border border-subtle bg-well py-0.5 pr-1 pl-2">
      <span className="mono text-[12.5px] text-ink" title={address}>
        {shortAddress(address, chars)}
      </span>
      <CopyButton value={address} className="!px-1.5 !py-0.5" />
      {link ? (
        <a
          href={explorerAddressUrl(address, cluster)}
          target="_blank"
          rel="noreferrer"
          className="rounded-[6px] p-1 text-faint transition-colors hover:bg-elevated hover:text-accent2"
          title="View on Solscan"
          onClick={(e) => e.stopPropagation()}
        >
          <ExternalLink size={12} />
        </a>
      ) : null}
    </span>
  );
}

export function TxLink({ sig, cluster = PUBLIC_CLUSTER }: { sig: string | null | undefined; cluster?: string }) {
  if (!sig) return <span className="text-faint">—</span>;
  return (
    <a
      href={explorerTxUrl(sig, cluster)}
      target="_blank"
      rel="noreferrer"
      className="mono inline-flex items-center gap-1 text-[12.5px] text-accent2/90 transition-colors hover:text-accent2 hover:underline"
      title={sig}
    >
      {shortAddress(sig, 4)}
      <ExternalLink size={11} />
    </a>
  );
}

const STATUS_STYLES: Record<string, { cls: string; label: string; dot: string }> = {
  active: { cls: "border-success/30 bg-success/10 text-success", label: "Active", dot: "bg-success" },
  success: { cls: "border-success/30 bg-success/10 text-success", label: "Succeeded", dot: "bg-success" },
  trialing: { cls: "border-accent/40 bg-accent/15 text-accent", label: "Trialing", dot: "bg-accent" },
  past_due: { cls: "border-warning/40 bg-warning/10 text-warning", label: "Past due", dot: "bg-warning" },
  failed: { cls: "border-danger/40 bg-danger/10 text-danger", label: "Failed", dot: "bg-danger" },
  pending: { cls: "border-subtle bg-elevated text-muted", label: "Pending", dot: "bg-muted" },
  canceled: { cls: "border-subtle bg-elevated text-muted", label: "Canceled", dot: "bg-faint" },
  cancelled: { cls: "border-subtle bg-elevated text-muted", label: "Canceled", dot: "bg-faint" },
  paused: { cls: "border-subtle bg-elevated text-muted", label: "Paused", dot: "bg-faint" },
};

export function StatusBadge({ status, label }: { status: string; label?: string }) {
  const s = STATUS_STYLES[status] ?? { cls: "border-subtle bg-elevated text-muted", label: status, dot: "bg-muted" };
  return (
    <span className={cn("badge", s.cls)}>
      <span className={cn("h-1.5 w-1.5 rounded-full", s.dot)} />
      {label ?? s.label}
    </span>
  );
}

export interface StatCardProps {
  label: string;
  value: string;
  sub?: string;
  icon?: LucideIcon;
  delta?: { value: string; positive?: boolean };
  accent?: boolean;
}

export function StatCard({ label, value, sub, icon: Icon, delta, accent }: StatCardProps) {
  return (
    <div className="card relative overflow-hidden p-5">
      {accent ? <div className="absolute inset-x-0 top-0 h-[2px] gradient-bg opacity-70" /> : null}
      <div className="flex items-center justify-between gap-3">
        <div className="eyebrow">{label}</div>
        {Icon ? <Icon size={15} className="text-faint" /> : null}
      </div>
      <div className="tabular mt-3 text-[30px] leading-none font-semibold tracking-[-0.035em] text-ink">{value}</div>
      <div className="mt-3 flex items-center gap-2 text-[12.5px] text-faint">
        {delta ? (
          <span className={cn("badge !px-2 !py-0", delta.positive ? "border-success/30 bg-success/10 text-success" : "border-warning/30 bg-warning/10 text-warning")}>
            {delta.value}
          </span>
        ) : null}
        {sub ? <span className="truncate">{sub}</span> : null}
      </div>
    </div>
  );
}

/* ------------------------------ Modal & Drawer ------------------------------ */

function useEscape(open: boolean, onClose: () => void) {
  useEffect(() => {
    if (!open) return;
    const handler = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    document.addEventListener("keydown", handler);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", handler);
      document.body.style.overflow = prev;
    };
  }, [open, onClose]);
}

export function Modal({
  open,
  onClose,
  title,
  description,
  children,
  footer,
  width = "max-w-lg",
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  description?: string;
  children: ReactNode;
  footer?: ReactNode;
  width?: string;
}) {
  useEscape(open, onClose);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-[80] flex items-center justify-center p-4" role="dialog" aria-modal="true" aria-label={title}>
      <div className="absolute inset-0 bg-[#062a52]/40 backdrop-blur-md" onClick={onClose} />
      <div className={cn("glass-panel animate-fade-up relative flex max-h-[90vh] w-full flex-col overflow-hidden", width)}>
        <div className="flex items-start justify-between gap-4 border-b border-subtle px-6 py-4.5">
          <div>
            <h2 className="text-[18px] font-semibold text-ink">{title}</h2>
            {description ? <p className="mt-1 text-[13px] text-muted">{description}</p> : null}
          </div>
          <button onClick={onClose} className="rounded-[10px] p-1.5 text-faint transition-colors hover:bg-white/70 hover:text-ink" aria-label="Close">
            <X size={18} />
          </button>
        </div>
        <div className="scrollbar-thin overflow-y-auto px-6 py-5">{children}</div>
        {footer ? <div className="flex items-center justify-end gap-2.5 border-t border-subtle px-6 py-4">{footer}</div> : null}
      </div>
    </div>
  );
}

export function Drawer({
  open,
  onClose,
  title,
  subtitle,
  children,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: ReactNode;
  children: ReactNode;
}) {
  useEscape(open, onClose);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-[80]" role="dialog" aria-modal="true" aria-label={title}>
      <div className="absolute inset-0 bg-[#062a52]/35 backdrop-blur-sm" onClick={onClose} />
      <aside className="glass-panel animate-fade-up absolute inset-y-0 right-0 flex w-full max-w-[540px] flex-col !rounded-none !border-y-0 !border-r-0">
        <div className="flex items-start justify-between gap-4 border-b border-subtle px-6 py-4.5">
          <div className="min-w-0">
            <h2 className="truncate text-[18px] font-semibold text-ink">{title}</h2>
            {subtitle ? <div className="mt-1 text-[13px] text-muted">{subtitle}</div> : null}
          </div>
          <button onClick={onClose} className="rounded-[10px] p-1.5 text-faint transition-colors hover:bg-white/70 hover:text-ink" aria-label="Close">
            <X size={18} />
          </button>
        </div>
        <div className="scrollbar-thin flex-1 overflow-y-auto px-6 py-5">{children}</div>
      </aside>
    </div>
  );
}

/* ------------------------------ Misc ------------------------------ */

export function PageHeader({ title, subtitle, actions }: { title: string; subtitle?: string; actions?: ReactNode }) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
      <div>
        <h1 className="text-[26px] leading-tight font-semibold tracking-[-0.035em] text-ink">{title}</h1>
        {subtitle ? <p className="mt-1.5 max-w-2xl text-[14px] text-muted">{subtitle}</p> : null}
      </div>
      {actions ? <div className="flex flex-wrap items-center gap-2.5">{actions}</div> : null}
    </div>
  );
}

export function EmptyState({ icon: Icon, title, message, action }: { icon?: LucideIcon; title: string; message?: string; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center px-6 py-12 text-center">
      {Icon ? (
        <div className="mb-4 rounded-[14px] border border-subtle bg-elevated p-3.5 text-muted">
          <Icon size={22} />
        </div>
      ) : null}
      <div className="text-[15px] font-semibold text-ink">{title}</div>
      {message ? <p className="mt-1.5 max-w-sm text-[13.5px] text-muted">{message}</p> : null}
      {action ? <div className="mt-5">{action}</div> : null}
    </div>
  );
}

export function ConfirmModal({
  open,
  onClose,
  onConfirm,
  title,
  children,
  confirmLabel = "Confirm",
  danger,
  busy,
}: {
  open: boolean;
  onClose: () => void;
  onConfirm: () => void;
  title: string;
  children: ReactNode;
  confirmLabel?: string;
  danger?: boolean;
  busy?: boolean;
}) {
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={title}
      width="max-w-md"
      footer={
        <>
          <button className="btn-secondary" onClick={onClose} disabled={busy}>
            Cancel
          </button>
          <button className={danger ? "btn-danger" : "btn-primary"} onClick={onConfirm} disabled={busy}>
            {busy ? <Spinner /> : null}
            {confirmLabel}
          </button>
        </>
      }
    >
      <div className="text-[14px] leading-relaxed text-muted">{children}</div>
    </Modal>
  );
}

/** Human-friendly token amount: at least `minDecimals` decimals, up to 6, trailing zeros trimmed. */
export function formatAmount(baseUnits: string | bigint | null | undefined, minDecimals = 2): string {
  const raw = formatTokenAmount(baseUnits ?? "0", 6, { trim: true });
  const [whole, frac = ""] = raw.split(".");
  const decimals = Math.max(minDecimals, frac.length);
  if (decimals === 0) return whole;
  return `${whole}.${(frac + "0".repeat(minDecimals)).slice(0, decimals)}`;
}

export function Amount({ amount, token, className }: { amount: string | bigint | null | undefined; token?: string | null; className?: string }) {
  return (
    <span className={cn("mono tabular font-medium text-ink", className)}>
      {formatAmount(amount)}
      {token ? <span className="ml-1 text-[12px] font-semibold text-muted">{token}</span> : null}
    </span>
  );
}

export function formatDate(ts: number | null | undefined, withTime = false): string {
  if (!ts) return "—";
  const d = new Date(ts * 1000);
  if (withTime) return d.toLocaleString("en-US", { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
  return d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
}

export function relativeTime(ts: number | null | undefined): string {
  if (!ts) return "—";
  const diff = ts - Math.floor(Date.now() / 1000);
  const abs = Math.abs(diff);
  const units: [Intl.RelativeTimeFormatUnit, number][] = [
    ["day", 86400],
    ["hour", 3600],
    ["minute", 60],
  ];
  const rtf = new Intl.RelativeTimeFormat("en", { numeric: "auto" });
  for (const [unit, secs] of units) {
    if (abs >= secs || unit === "minute") return rtf.format(Math.round(diff / secs), unit);
  }
  return rtf.format(Math.round(diff / 60), "minute");
}
