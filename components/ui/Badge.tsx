import type { HTMLAttributes, ReactNode } from "react";

type BadgeTone = "info" | "success" | "warning" | "danger" | "neutral";
type BadgeSize = "sm" | "md";

interface BadgeProps extends HTMLAttributes<HTMLSpanElement> {
  children: ReactNode;
  tone?: BadgeTone;
  size?: BadgeSize;
}

const tones: Record<BadgeTone, string> = {
  info: "border-[#DBEAFE] bg-[#EFF6FF] text-[#1D4ED8]",
  success: "border-[#A7F3D0] bg-[#ECFDF5] text-[#047857]",
  warning: "border-[#FDE68A] bg-[#FFFBEB] text-[#92400E]",
  danger: "border-[#FECACA] bg-[#FEF2F2] text-[#B91C1C]",
  neutral: "border-[#E2E8F0] bg-[#F1F5F9] text-[#475569]",
};

const sizes: Record<BadgeSize, string> = {
  sm: "gap-1 px-2 py-0.5 text-[10px]",
  md: "gap-1.5 px-2.5 py-1 text-xs",
};

export function Badge({
  children,
  tone = "info",
  size = "sm",
  className = "",
  ...props
}: BadgeProps) {
  return (
    <span
      className={[
        "inline-flex items-center rounded-full border font-semibold uppercase tracking-wide",
        tones[tone],
        sizes[size],
        className,
      ]
        .filter(Boolean)
        .join(" ")}
      {...props}
    >
      {children}
    </span>
  );
}
