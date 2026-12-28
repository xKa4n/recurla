"use client";

import type { CSSProperties, ReactNode } from "react";

export interface RecurlaButtonProps {
  /** Checkout plan id, e.g. "pl_abc123". */
  planId: string;
  /** Recurla deployment base URL. Defaults to https://recurla.com */
  baseUrl?: string;
  /** Where to open checkout. Defaults to a new tab. */
  target?: "_blank" | "_self";
  children?: ReactNode;
  className?: string;
  style?: CSSProperties;
  /** Optional click hook (e.g. analytics). */
  onClick?: () => void;
}

/**
 * Drop-in subscribe button that opens the hosted Recurla checkout.
 *
 *   import { RecurlaButton } from "@recurla/sdk/react";
 *   <RecurlaButton planId="pl_abc" />
 */
export function RecurlaButton({ planId, baseUrl = "https://recurla.com", target = "_blank", children, className, style, onClick }: RecurlaButtonProps) {
  const href = `${baseUrl.replace(/\/$/, "")}/pay/${encodeURIComponent(planId)}`;
  const defaultStyle: CSSProperties = {
    display: "inline-flex",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    padding: "10px 18px",
    borderRadius: 12,
    fontWeight: 600,
    fontSize: 14,
    color: "#07110c",
    background: "linear-gradient(135deg, #9945FF 0%, #14F195 100%)",
    textDecoration: "none",
    cursor: "pointer",
    ...style,
  };
  return (
    <a
      href={href}
      target={target}
      rel={target === "_blank" ? "noopener noreferrer" : undefined}
      className={className}
      style={className ? style : defaultStyle}
      onClick={onClick}
    >
      {children ?? "Subscribe"}
    </a>
  );
}

export default RecurlaButton;
