import type { IconProps, TablerIcon } from "@tabler/icons-react";

// The project's icon set is Tabler (shadcn preset). Pass the icon component
// itself (`icon={IconHome}`); inside shadcn components icons are sized by the
// component, in buttons mark them with `data-icon`.
export function Icon({ icon: Glyph, ...props }: IconProps & { icon: TablerIcon }) {
  return <Glyph stroke={2} {...props} />;
}
