import { IconSearch, IconTrash } from "@tabler/icons-react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { cn } from "cn";
import { useEffect, useState } from "react";
import { useApi } from "@/api/ApiProvider";
import { useMe } from "@/collab/usePresence";
import { Icon } from "@/components/icon";
import { Button } from "@/components/ui/button";
import { ScrollArea } from "@/components/ui/scroll-area";
import { toastError } from "@/lib/notify";
import { userColor } from "@/lib/user-color";
import { initials } from "@/shell/UserMenu";
import { type SavedConversation, useAgent } from "./agent-store";
import { CHANGES, plural } from "./Proposal";

type Filter = "all" | "mine" | "page";

const DAY = 86_400_000;
const time = new Intl.DateTimeFormat("ru", { hour: "2-digit", minute: "2-digit" });
const weekday = new Intl.DateTimeFormat("ru", { weekday: "short" });
const date = new Intl.DateTimeFormat("ru", { day: "numeric", month: "short" });

const startOfDay = (at: number) => {
  const d = new Date(at);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
};

// «Сегодня», «Вчера», «На этой неделе», «Раньше», and the time to show.
export function when(iso: string, now: number): { group: string; label: string } {
  const at = new Date(iso).getTime();
  const days = Math.round((startOfDay(now) - startOfDay(at)) / DAY);
  if (days <= 0) return { group: "Сегодня", label: time.format(at) };
  if (days === 1) return { group: "Вчера", label: time.format(at) };
  if (days < 7) return { group: "На этой неделе", label: weekday.format(at) };
  return { group: "Раньше", label: date.format(at) };
}

function Outcome({ item }: { item: SavedConversation }) {
  if (item.outcome === "edits") {
    return (
      <span className="rounded-[5px] bg-success/12 px-1.5 py-px text-[11px] text-success">
        Готово · {item.edits} {plural(item.edits, CHANGES)}
      </span>
    );
  }
  if (item.outcome === "rolledback") {
    return (
      <span className="rounded-[5px] bg-warning/12 px-1.5 py-px text-[11px] text-warning">
        Откачено
      </span>
    );
  }
  return (
    <span className="rounded-[5px] bg-muted px-1.5 py-px text-[11px] text-muted-foreground">
      Только ответ
    </span>
  );
}

// «История диалогов»: every conversation of the project, from every member,
// newest first, with search and «Все / Мои / Эта страница»; a click opens
// one (on its page), the bin deletes one's own.
export function HistoryView({
  projectId,
  pageId,
  onOpen,
}: {
  projectId: string;
  pageId: string;
  onOpen(item: SavedConversation): void;
}) {
  const api = useApi();
  const me = useMe();
  const queryClient = useQueryClient();
  const remove = useAgent((state) => state.remove);
  const current = useAgent((state) => state.conversationIds[pageId]);
  const [query, setQuery] = useState("");
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  useEffect(() => {
    const timer = window.setTimeout(() => setSearch(query.trim()), 250);
    return () => window.clearTimeout(timer);
  }, [query]);
  const key = ["projects", projectId, "agent", "conversations", search];
  const list = useQuery({
    queryKey: key,
    queryFn: () =>
      api.get<SavedConversation[]>(
        `/projects/${projectId}/agent/conversations${search ? `?q=${encodeURIComponent(search)}` : ""}`,
      ),
    staleTime: 0,
  });
  const all = list.data ?? [];
  const mine = all.filter((item) => item.author.id === me?.id);
  const here = all.filter((item) => item.pageId === pageId);
  const shown = filter === "mine" ? mine : filter === "page" ? here : all;
  const now = Date.now();
  const groups: { name: string; items: (SavedConversation & { label: string })[] }[] = [];
  for (const item of shown) {
    const { group, label } = when(item.updatedAt, now);
    const last = groups.at(-1);
    if (last?.name === group) last.items.push({ ...item, label });
    else groups.push({ name: group, items: [{ ...item, label }] });
  }
  const chip = (value: Filter, text: string) => (
    <button
      type="button"
      aria-pressed={filter === value}
      onClick={() => setFilter(value)}
      className="h-6 rounded-md border px-2 font-medium text-[11.5px] text-muted-foreground hover:text-foreground aria-pressed:border-transparent aria-pressed:bg-ring/12 aria-pressed:text-ring"
    >
      {text}
    </button>
  );

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex shrink-0 flex-col gap-2 px-3 pt-3 pb-2">
        <label className="flex h-8 items-center gap-2 rounded-lg border border-input bg-card px-2 inset-shadow-field focus-within:border-ring">
          <Icon icon={IconSearch} className="size-4 shrink-0 text-muted-foreground" />
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Поиск по диалогам"
            aria-label="Поиск по диалогам"
            className="min-w-0 flex-1 bg-transparent text-[13px] outline-none placeholder:text-muted-foreground"
          />
        </label>
        <div className="flex flex-wrap gap-1">
          {chip("all", `Все · ${all.length}`)}
          {chip("mine", `Мои · ${mine.length}`)}
          {chip("page", "Эта страница")}
        </div>
      </div>
      <ScrollArea className="min-h-0 flex-1">
        <div className="flex flex-col px-1.5 pb-3">
          {list.isPending && (
            <p className="px-2 py-3 text-[12.5px] text-muted-foreground">Загружаю…</p>
          )}
          {list.isError && (
            <p className="px-2 py-3 text-[12.5px] text-destructive">
              Не удалось загрузить историю.
            </p>
          )}
          {list.isSuccess && shown.length === 0 && (
            <p className="px-2 py-3 text-[12.5px] text-muted-foreground">
              {search ? "Ничего не нашлось." : "Диалогов пока нет."}
            </p>
          )}
          {groups.map((group) => (
            <div key={group.name} className="flex flex-col">
              <span className="px-2 pt-2.5 pb-1 font-semibold text-[11px] text-muted-foreground">
                {group.name}
              </span>
              {group.items.map((item) => {
                const color = userColor(item.author.id);
                const own = item.author.id === me?.id;
                return (
                  <div key={item.id} className="group relative">
                    <button
                      type="button"
                      onClick={() => onOpen(item)}
                      aria-current={item.id === current ? "true" : undefined}
                      className={cn(
                        "flex w-full items-start gap-2 rounded-md px-2 py-1.5 text-left outline-none hover:bg-accent focus-visible:bg-accent",
                        item.id === current && "bg-accent",
                      )}
                    >
                      <span
                        className="mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-full font-semibold text-[10px]"
                        style={{ background: color.bg, color: color.fg }}
                      >
                        {initials(item.author.name)}
                      </span>
                      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                        <span className="flex items-baseline gap-2">
                          <span className="min-w-0 flex-1 truncate font-medium text-[13px]">
                            {item.title || "Без названия"}
                          </span>
                          <span className="shrink-0 text-[11px] text-muted-foreground">
                            {item.label}
                          </span>
                        </span>
                        <span className="truncate text-muted-foreground text-xs">
                          {own ? "Вы" : item.author.name} · {item.pageName}
                        </span>
                        <span>
                          <Outcome item={item} />
                        </span>
                      </span>
                    </button>
                    {own && (
                      <Button
                        variant="ghost"
                        size="icon-sm"
                        aria-label={`Удалить диалог «${item.title}»`}
                        title="Удалить"
                        className="absolute right-1 bottom-1.5 opacity-0 group-hover:opacity-100 focus-visible:opacity-100"
                        onClick={() =>
                          void remove({ api, projectId, pageId: item.pageId, id: item.id })
                            .then(() =>
                              queryClient.invalidateQueries({ queryKey: key, exact: true }),
                            )
                            .catch((error: unknown) =>
                              toastError(error, "Не удалось удалить диалог"),
                            )
                        }
                      >
                        <Icon icon={IconTrash} />
                      </Button>
                    )}
                  </div>
                );
              })}
            </div>
          ))}
        </div>
      </ScrollArea>
    </div>
  );
}
