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

export function LogoMark({ size = 30 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" fill="none" aria-hidden="true">
      <defs>
        <linearGradient id="recurla-grad" x1="0" y1="0" x2="32" y2="32" gradientUnits="userSpaceOnUse">
          <stop stopColor="#9945FF" />
          <stop offset="1" stopColor="#14F195" />
        </linearGradient>
      </defs>
      <rect width="32" height="32" rx="9" fill="url(#recurla-grad)" />
      <path
        d="M10 22V10h7.2c2.7 0 4.6 1.7 4.6 4.2 0 1.9-1.1 3.3-2.8 3.9l3.1 3.9h-3.7l-2.6-3.5h-2.6V22H10Zm3.2-6.1h3.7c1.2 0 1.9-.6 1.9-1.6s-.7-1.6-1.9-1.6h-3.7v3.2Z"
        fill="#07110C"
      />
    </svg>
  );
}

export function Logo({ href = "/", subtitle }: { href?: string; subtitle?: string }) {
  return (
    <a href={href} className="group inline-flex items-center gap-2.5">
      <LogoMark />
      <span className="flex flex-col leading-none">
        <span className="text-[17px] font-bold tracking-[-0.2px] text-ink">Recurla</span>
        {subtitle ? <span className="mt-0.5 text-[10px] font-medium tracking-wide text-faint uppercase">{subtitle}</span> : null}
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
    <span className="inline-flex items-center gap-1 rounded-[8px] border border-subtle bg-[#0e1117] py-0.5 pr-1 pl-2">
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
  trialing: { cls: "border-accent/40 bg-accent/15 text-[#c4a1ff]", label: "Trialing", dot: "bg-accent" },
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
      {accent ? <div className="absolute inset-x-0 top-0 h-px gradient-bg opacity-80" /> : null}
      <div className="flex items-start justify-between gap-3">
        <div className="text-[12.5px] font-semibold tracking-[0.2px] text-muted">{label}</div>
        {Icon ? (
          <span className="rounded-[10px] border border-subtle bg-elevated p-2 text-muted">
            <Icon size={16} />
          </span>
        ) : null}
      </div>
      <div className="tabular mt-2.5 text-[28px] leading-none font-bold tracking-[-0.5px] text-ink">{value}</div>
      <div className="mt-2.5 flex items-center gap-2 text-[12.5px] text-faint">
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
      <div className="absolute inset-0 bg-black/65 backdrop-blur-sm" onClick={onClose} />
      <div className={cn("animate-fade-up relative flex max-h-[90vh] w-full flex-col rounded-[18px] border border-subtle bg-surface shadow-[0_30px_80px_-20px_rgba(0,0,0,0.9)]", width)}>
        <div className="flex items-start justify-between gap-4 border-b border-subtle px-6 py-4.5">
          <div>
            <h2 className="text-[18px] font-semibold text-ink">{title}</h2>
            {description ? <p className="mt-1 text-[13px] text-muted">{description}</p> : null}
          </div>
          <button onClick={onClose} className="rounded-[10px] p-1.5 text-faint transition-colors hover:bg-elevated hover:text-ink" aria-label="Close">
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
      <div className="absolute inset-0 bg-black/60 backdrop-blur-[2px]" onClick={onClose} />
      <aside className="animate-fade-up absolute inset-y-0 right-0 flex w-full max-w-[540px] flex-col border-l border-subtle bg-surface shadow-[-30px_0_80px_-30px_rgba(0,0,0,0.9)]">
        <div className="flex items-start justify-between gap-4 border-b border-subtle px-6 py-4.5">
          <div className="min-w-0">
            <h2 className="truncate text-[18px] font-semibold text-ink">{title}</h2>
            {subtitle ? <div className="mt-1 text-[13px] text-muted">{subtitle}</div> : null}
          </div>
          <button onClick={onClose} className="rounded-[10px] p-1.5 text-faint transition-colors hover:bg-elevated hover:text-ink" aria-label="Close">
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
        <h1 className="text-[28px] leading-tight font-bold tracking-[-0.4px] text-ink">{title}</h1>
        {subtitle ? <p className="mt-1.5 max-w-2xl text-[14.5px] text-muted">{subtitle}</p> : null}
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
