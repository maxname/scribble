import type { Role } from "@/api/types";
import { Badge } from "@/components/ui/badge";

const VARIANT = { owner: "default", editor: "secondary", viewer: "outline" } as const;

export function RoleBadge({ role }: { role: Role }) {
  return <Badge variant={VARIANT[role]}>{role}</Badge>;
}
