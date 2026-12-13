import type { HTMLAttributes } from "react";
import type { LucideIcon } from "lucide-react";

type IconTileSize = "sm" | "md" | "lg";

interface IconTileProps extends HTMLAttributes<HTMLSpanElement> {
  icon: LucideIcon;
  size?: IconTileSize;
}

const tileSizes: Record<IconTileSize, string> = {
  sm: "size-10 rounded-lg",
  md: "size-12 rounded-xl",
  lg: "size-14 rounded-xl",
};

const iconSizes: Record<IconTileSize, number> = {
  sm: 18,
  md: 22,
  lg: 26,
};

export function IconTile({
  icon: Icon,
  size = "md",
  className = "",
  ...props
}: IconTileProps) {
  return (
    <span
      className={[
        "inline-flex shrink-0 items-center justify-center border border-[#DBEAFE] bg-[#EFF6FF] text-[#2563EB]",
        tileSizes[size],
        className,
      ]
        .filter(Boolean)
        .join(" ")}
      {...props}
    >
      <Icon size={iconSizes[size]} aria-hidden="true" />
    </span>
  );
}
