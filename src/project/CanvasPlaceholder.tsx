import { LayersIcon, SquareLock02Icon } from "@hugeicons/core-free-icons";
import { type CollabStatus, useCollabDoc } from "@/collab/useCollabDoc";
import { Icon } from "@/components/icon";
import { Badge } from "@/components/ui/badge";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty";
import { Spinner } from "@/components/ui/spinner";

const COLLAB_URL = import.meta.env.VITE_COLLAB_URL ?? "ws://127.0.0.1:1234";

const STATUS: Record<Exclude<CollabStatus, "unauthorized">, string> = {
  connecting: "Connecting…",
  synced: "Live",
  disconnected: "Reconnecting…",
};

// Stand-in for the infinite canvas: opens the page document with the user's
// permissions and shows the connection state. Pixi.js mounts here later.
export function CanvasPlaceholder({ pageId, pageName }: { pageId: string; pageName: string }) {
  const { status, readOnly } = useCollabDoc(`page:${pageId}`, COLLAB_URL);

  if (status === "unauthorized") {
    return (
      <Empty className="h-full">
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <Icon icon={SquareLock02Icon} />
          </EmptyMedia>
          <EmptyTitle role="alert">Page deleted or access revoked</EmptyTitle>
          <EmptyDescription>
            This page is no longer available to you. Pick another page or ask the owner for access.
          </EmptyDescription>
        </EmptyHeader>
      </Empty>
    );
  }

  return (
    <div className="relative h-full bg-[radial-gradient(var(--color-border)_1px,transparent_1px)] [background-size:16px_16px]">
      <div aria-live="polite" className="absolute top-2 right-2 flex items-center gap-1">
        {readOnly && status === "synced" && <Badge variant="outline">View only</Badge>}
        <Badge variant={status === "synced" ? "secondary" : "outline"}>
          {status !== "synced" && <Spinner data-icon="inline-start" />}
          {STATUS[status]}
        </Badge>
      </div>
      <Empty className="h-full">
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <Icon icon={LayersIcon} />
          </EmptyMedia>
          <EmptyTitle>{pageName}</EmptyTitle>
          <EmptyDescription>The infinite canvas for this page will live here.</EmptyDescription>
        </EmptyHeader>
      </Empty>
    </div>
  );
}
