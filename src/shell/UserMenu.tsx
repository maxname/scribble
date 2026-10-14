import { IconLogout } from "@tabler/icons-react";
import { useAuth } from "react-oidc-context";
import { Icon } from "@/components/icon";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";

export function initials(name: string): string {
  const letters = name
    .split(/[\s._@-]+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? "");
  return letters.join("") || "?";
}

// A round initials avatar tinted with the accent colour.
function UserAvatar({ name, className }: { name: string; className?: string }) {
  return (
    <Avatar className={className}>
      <AvatarFallback className="bg-primary-soft font-semibold text-primary-soft-foreground">
        {initials(name)}
      </AvatarFallback>
    </Avatar>
  );
}

export function UserMenu() {
  const auth = useAuth();
  const profile = auth.user?.profile;
  const name = profile?.preferred_username ?? profile?.email ?? "Аккаунт";

  return (
    <DropdownMenu>
      <Tooltip>
        <TooltipTrigger
          render={
            <DropdownMenuTrigger
              render={
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label="Аккаунт"
                  className="rounded-full hover:bg-transparent aria-expanded:bg-transparent"
                />
              }
            />
          }
        >
          <UserAvatar
            name={name}
            className="size-7 text-xs transition-shadow group-aria-expanded/button:shadow-[0_0_0_2px_var(--sidebar),0_0_0_3.5px_var(--ring)]"
          />
        </TooltipTrigger>
        <TooltipContent>{name}</TooltipContent>
      </Tooltip>
      <DropdownMenuContent align="end" className="w-62">
        <DropdownMenuGroup>
          <DropdownMenuLabel className="flex items-center gap-2.5 px-2 pt-2 pb-2.5">
            <UserAvatar name={name} className="size-8 text-[13px]" />
            <div className="flex min-w-0 flex-col">
              <span className="truncate text-sm font-semibold text-foreground">{name}</span>
              <span className="truncate text-xs font-normal text-muted-foreground">
                {profile?.email}
              </span>
            </div>
          </DropdownMenuLabel>
        </DropdownMenuGroup>
        <DropdownMenuSeparator />
        <DropdownMenuGroup>
          <DropdownMenuItem onClick={() => void auth.signoutRedirect()}>
            <Icon icon={IconLogout} />
            Выйти
          </DropdownMenuItem>
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
