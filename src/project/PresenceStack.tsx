import { IconSparkles } from "@tabler/icons-react";
import { cn } from "cn";
import { useNavigate } from "react-router";
import { useMembers, usePages } from "@/api/queries";
import type { Project } from "@/api/types";
import type { AgentPeer, Peer, Presence } from "@/collab/presence";
import { Icon } from "@/components/icon";
import { ROLE_LABEL } from "@/components/role-badge";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Separator } from "@/components/ui/separator";
import { userColor } from "@/lib/user-color";
import { initials } from "@/shell/UserMenu";
import { projectPath } from "@/tabs/model";

const SHOWN = 3;

function PeerAvatar({ peer, size, ring }: { peer: Peer; size: number; ring?: boolean }) {
  const color = userColor(peer.user.id);
  return (
    <span
      className={cn(
        "relative flex shrink-0 items-center justify-center rounded-full font-semibold text-[11px]",
        ring && "-ml-1.5 border-2 border-card first:ml-0",
      )}
      style={{ width: size, height: size, background: color.bg, color: color.fg }}
    >
      {initials(peer.user.name)}
    </span>
  );
}

function AgentAvatar({ size, ring }: { size: number; ring?: boolean }) {
  return (
    <span
      className={cn(
        "relative flex shrink-0 items-center justify-center rounded-full bg-primary-soft text-primary-soft-foreground",
        ring && "-ml-1.5 border-2 border-card first:ml-0",
      )}
      style={{ width: size, height: size }}
    >
      <Icon icon={IconSparkles} className="size-3.5" />
    </span>
  );
}

// Who else is in the project: overlapping avatars (people on this page
// first), opening a list by page. Hidden when nobody else is here.
export function PresenceStack({ project, presence }: { project: Project; presence: Presence }) {
  const navigate = useNavigate();
  const members = useMembers(project.id);
  const pages = usePages(project.id);
  const peers = [...presence.here, ...presence.elsewhere];
  const { agents } = presence;
  if (peers.length === 0 && agents.length === 0) {
    return null;
  }
  const role = (peer: Peer) => {
    const member = members.data?.find((item) => item.userId === peer.user.id);
    return member ? ROLE_LABEL[member.role] : "";
  };
  const pageName = (id: string | null) => pages.data?.find((page) => page.id === id)?.name;
  const extra = peers.length - SHOWN;
  const label = [
    presence.here.length > 0
      ? `На этой странице: ${presence.here.length}, в проекте: ${peers.length}`
      : `В проекте: ${peers.length}`,
    agents.length > 0 ? `агентов за работой: ${agents.length}` : "",
  ]
    .filter(Boolean)
    .join(", ");

  const agentRow = (agent: AgentPeer) => {
    const page = pageName(agent.pageId);
    const owner = agent.mine ? "по вашей просьбе" : `по просьбе: ${agent.owner.name}`;
    return (
      <li
        key={`${agent.owner.id}:${agent.pageId}`}
        className="flex h-11 w-full items-center gap-2.5 rounded-md px-2"
      >
        <AgentAvatar size={28} />
        <span className="flex min-w-0 flex-1 flex-col text-left">
          <span className="truncate font-medium text-[13px]">Агент · {agent.label}</span>
          <span className="truncate text-muted-foreground text-xs">
            {[owner, page].filter(Boolean).join(" · ")}
          </span>
        </span>
      </li>
    );
  };

  const row = (peer: Peer, here: boolean) => {
    const page = pageName(peer.pageId);
    const subtitle = [here ? null : page, role(peer)].filter(Boolean).join(" · ");
    const content = (
      <>
        <span className="relative">
          <PeerAvatar peer={peer} size={28} />
          <span
            className={cn(
              "absolute -right-px -bottom-px size-2.25 rounded-full border-2 border-popover",
              here ? "bg-success" : "bg-muted-foreground/50",
            )}
          />
        </span>
        <span className="flex min-w-0 flex-1 flex-col text-left">
          <span className="truncate font-medium text-[13px]">{peer.user.name}</span>
          {subtitle && <span className="truncate text-muted-foreground text-xs">{subtitle}</span>}
        </span>
        <span
          title="Цвет курсора"
          className="size-2.5 shrink-0 rounded-[3px]"
          style={{ background: userColor(peer.user.id).solid }}
        />
      </>
    );
    const rowClass = "flex h-11 w-full items-center gap-2.5 rounded-md px-2";
    return here || !peer.pageId ? (
      <li key={peer.user.id} className={rowClass}>
        {content}
      </li>
    ) : (
      <li key={peer.user.id}>
        <button
          type="button"
          title={page ? `Открыть «${page}»` : undefined}
          onClick={() => peer.pageId && void navigate(projectPath(project.id, peer.pageId))}
          className={cn(rowClass, "outline-none hover:bg-accent focus-visible:bg-accent")}
        >
          {content}
        </button>
      </li>
    );
  };

  return (
    <Popover>
      <PopoverTrigger
        aria-label={label}
        title={label}
        className="flex h-8 items-center rounded-lg pr-1.5 pl-3 outline-none hover:bg-accent focus-visible:ring-3 focus-visible:ring-ring/50 aria-expanded:bg-accent"
      >
        {peers.slice(0, SHOWN).map((peer) => (
          <PeerAvatar key={peer.user.id} peer={peer} size={28} ring />
        ))}
        {extra > 0 && (
          <span className="-ml-1.5 flex size-7 items-center justify-center rounded-full border-2 border-card bg-muted font-semibold text-[11px] text-muted-foreground">
            +{extra}
          </span>
        )}
        {agents.length > 0 && <AgentAvatar size={28} ring />}
      </PopoverTrigger>
      <PopoverContent align="end" className="w-66 gap-0 p-1">
        {presence.here.length > 0 && (
          <>
            <h3 className="px-2 pt-2 pb-1 font-semibold text-muted-foreground text-xs">
              На этой странице · {presence.here.length}
            </h3>
            <ul>{presence.here.map((peer) => row(peer, true))}</ul>
          </>
        )}
        {presence.here.length > 0 && presence.elsewhere.length > 0 && (
          <Separator className="-mx-1 my-1 w-auto" />
        )}
        {presence.elsewhere.length > 0 && (
          <>
            <h3 className="px-2 pt-1.5 pb-1 font-semibold text-muted-foreground text-xs">
              На других страницах · {presence.elsewhere.length}
            </h3>
            <ul>{presence.elsewhere.map((peer) => row(peer, false))}</ul>
          </>
        )}
        {peers.length > 0 && agents.length > 0 && <Separator className="-mx-1 my-1 w-auto" />}
        {agents.length > 0 && (
          <>
            <h3 className="px-2 pt-1.5 pb-1 font-semibold text-muted-foreground text-xs">
              Агенты · {agents.length}
            </h3>
            <ul>{agents.map(agentRow)}</ul>
          </>
        )}
      </PopoverContent>
    </Popover>
  );
}
