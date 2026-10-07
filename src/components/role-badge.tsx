import type { Role } from "@/api/types";
import { Badge } from "@/components/ui/badge";

const VARIANT = { owner: "default", editor: "secondary", viewer: "outline" } as const;

// Display names only; the role values stay "owner" | "editor" | "viewer".
export const ROLE_LABEL: Record<Role, string> = {
  owner: "Владелец",
  editor: "Редактор",
  viewer: "Читатель",
};

export function RoleBadge({ role }: { role: Role }) {
  return <Badge variant={VARIANT[role]}>{ROLE_LABEL[role]}</Badge>;
}
