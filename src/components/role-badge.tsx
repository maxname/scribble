import type { Role } from "@/api/types";
import { Badge } from "@/components/ui/badge";

// Soft tints instead of solid badges: owner in the accent, editor in info.
const TINT: Record<Role, string> = {
  owner: "bg-primary-soft text-primary-soft-foreground",
  editor: "bg-info/10 text-info",
  viewer: "bg-secondary text-secondary-foreground",
};

// Display names only; the role values stay "owner" | "editor" | "viewer".
export const ROLE_LABEL: Record<Role, string> = {
  owner: "Владелец",
  editor: "Редактор",
  viewer: "Читатель",
};

export function RoleBadge({ role }: { role: Role }) {
  return (
    <Badge variant="secondary" className={TINT[role]}>
      {ROLE_LABEL[role]}
    </Badge>
  );
}
