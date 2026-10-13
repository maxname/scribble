import { IconHistory, IconTrash } from "@tabler/icons-react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { cn } from "cn";
import { useState } from "react";
import { toast } from "sonner";
import { useApi } from "@/api/ApiProvider";
import { Icon } from "@/components/icon";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { formatRelative } from "@/home/filter";
import { toastError } from "@/lib/notify";
import { type SavedConversation, useAgent } from "./agent-store";
import { plural } from "./Proposal";

const MESSAGES = ["сообщение", "сообщения", "сообщений"] as const;

// «История диалогов»: my saved conversations on this page, newest first; a
// click opens one, the bin deletes it.
export function HistoryButton({ projectId, pageId }: { projectId: string; pageId: string }) {
  const api = useApi();
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const current = useAgent((state) => state.conversationIds[pageId]);
  const openConversation = useAgent((state) => state.open);
  const remove = useAgent((state) => state.remove);
  const key = ["projects", projectId, "pages", pageId, "agent", "conversations"];
  const list = useQuery({
    queryKey: key,
    queryFn: () =>
      api.get<SavedConversation[]>(`/projects/${projectId}/pages/${pageId}/agent/conversations`),
    enabled: open,
    staleTime: 0,
  });
  const where = { api, projectId, pageId };
  const now = Date.now();

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        render={
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label="История диалогов"
            title="История диалогов"
          />
        }
      >
        <Icon icon={IconHistory} />
      </PopoverTrigger>
      <PopoverContent align="end" className="w-72 gap-0 p-1">
        <h3 className="px-2 pt-2 pb-1 font-semibold text-muted-foreground text-xs">
          История диалогов
        </h3>
        {list.isPending && (
          <p className="px-2 py-3 text-[12.5px] text-muted-foreground">Загружаю…</p>
        )}
        {list.isError && (
          <p className="px-2 py-3 text-[12.5px] text-destructive">Не удалось загрузить историю.</p>
        )}
        {list.data?.length === 0 && (
          <p className="px-2 py-3 text-[12.5px] text-muted-foreground">
            Сохранённых диалогов на этой странице пока нет.
          </p>
        )}
        <ul className="max-h-80 overflow-y-auto">
          {list.data?.map((item) => (
            <li key={item.id} className="group relative">
              <button
                type="button"
                aria-current={item.id === current ? "true" : undefined}
                onClick={() => {
                  setOpen(false);
                  void openConversation({ ...where, id: item.id }).then((ok) => {
                    if (!ok)
                      toast.error("Диалог не открылся", { description: "Возможно, его удалили." });
                  });
                }}
                className={cn(
                  "flex w-full flex-col rounded-md px-2 py-1.5 pr-9 text-left outline-none hover:bg-accent focus-visible:bg-accent",
                  item.id === current && "bg-accent",
                )}
              >
                <span className="truncate text-[13px]">{item.title || "Без названия"}</span>
                <span className="text-muted-foreground text-xs">
                  {formatRelative(item.updatedAt, now)} · {item.messages}{" "}
                  {plural(item.messages, MESSAGES)}
                </span>
              </button>
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label={`Удалить диалог «${item.title}»`}
                title="Удалить"
                className="absolute top-1.5 right-1 opacity-0 group-hover:opacity-100 focus-visible:opacity-100"
                onClick={() =>
                  void remove({ ...where, id: item.id })
                    .then(() => queryClient.invalidateQueries({ queryKey: key, exact: true }))
                    .catch((error: unknown) => toastError(error, "Не удалось удалить диалог"))
                }
              >
                <Icon icon={IconTrash} />
              </Button>
            </li>
          ))}
        </ul>
      </PopoverContent>
    </Popover>
  );
}
