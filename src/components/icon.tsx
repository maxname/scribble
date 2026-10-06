import { HugeiconsIcon, type HugeiconsIconProps } from "@hugeicons/react";

// The project's icon set is Hugeicons (shadcn "mira" preset). Inside shadcn
// components icons are sized by the component; pass `data-icon` in buttons.
export function Icon(props: HugeiconsIconProps) {
  return <HugeiconsIcon strokeWidth={2} {...props} />;
}
