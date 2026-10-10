// The icon picker's «Iconify» tab: search Iconify's open icon sets by name,
// filter by set and by colour; a click saves the icon to the project library
// (once — it is found there by its name next time) and adds it to the block.
import { IconSearch, IconX } from "@tabler/icons-react";
import { useQuery } from "@tanstack/react-query";
import { cn } from "cn";
import { useEffect, useMemo, useState } from "react";
import { useAssets, useUploadAssets } from "@/api/queries";
import { Icon } from "@/components/icon";
import { InputGroup, InputGroupAddon, InputGroupInput } from "@/components/ui/input-group";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { toastError } from "@/lib/notify";
import { fetchIconSvg, hasCyrillic, iconUrl, searchIcons, suggestions } from "./iconify";
import { Segmented } from "./StylePanel";

const PAGE = 24;
const EXAMPLES = ["postgres", "kafka", "kubernetes", "nginx", "server", "database"];
type Tone = "all" | "color" | "mono";

export function IconifyTab({
  projectId,
  picked,
  onPick,
}: {
  projectId: string;
  // Asset ids already in the block.
  picked: readonly string[];
  // Toggles a library image in the block.
  onPick(assetId: string): void;
}) {
  const [query, setQuery] = useState("");
  const [asked, setAsked] = useState("");
  const [set, setSet] = useState("all");
  const [tone, setTone] = useState<Tone>("all");
  const [shown, setShown] = useState(PAGE);
  const [saving, setSaving] = useState<string | null>(null);
  const assets = useAssets(projectId);
  const upload = useUploadAssets(projectId);

  // Searches as you type, a moment after the last key.
  useEffect(() => {
    const timer = setTimeout(() => setAsked(query.trim().toLowerCase()), 300);
    return () => clearTimeout(timer);
  }, [query]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: a new search starts over
  useEffect(() => {
    setSet("all");
    setShown(PAGE);
  }, [asked]);

  const search = useQuery({
    queryKey: ["iconify", asked],
    queryFn: ({ signal }) => searchIcons(asked, signal),
    enabled: asked.length >= 2 && !hasCyrillic(asked),
    staleTime: Number.POSITIVE_INFINITY,
    retry: 1,
  });
  const result = search.data;
  const found = useMemo(
    () =>
      (result?.icons ?? []).filter((id) => {
        const prefix = id.split(":")[0] ?? "";
        const palette = result?.sets[prefix]?.palette ?? false;
        return (
          (set === "all" || prefix === set) &&
          (tone === "all" || (tone === "color" ? palette : !palette))
        );
      }),
    [result, set, tone],
  );
  const setCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const id of result?.icons ?? []) {
      const prefix = id.split(":")[0] ?? "";
      counts.set(prefix, (counts.get(prefix) ?? 0) + 1);
    }
    return [...counts.entries()].sort((a, b) => b[1] - a[1]);
  }, [result]);
  const words = useMemo(() => suggestions(asked, result?.icons ?? []), [asked, result]);
  const setItems = [
    { value: "all", label: `Все наборы · ${setCounts.length}` },
    ...setCounts.map(([prefix, n]) => ({
      value: prefix,
      label: `${result?.sets[prefix]?.name ?? prefix} · ${n}`,
    })),
  ];

  // Library images by name (an Iconify icon is saved as «prefix:name.svg»).
  const byName = new Map((assets.data ?? []).map((a) => [a.name.replace(/\.svg$/i, ""), a.id]));

  const pick = async (id: string) => {
    const known = byName.get(id);
    if (known) {
      onPick(known);
      return;
    }
    setSaving(id);
    try {
      const svg = await fetchIconSvg(id);
      const file = new File([svg], `${id}.svg`, { type: "image/svg+xml" });
      const [record] = await upload.mutateAsync([file]);
      if (record) onPick(record.id);
    } catch (error) {
      toastError(error, "Не удалось добавить иконку");
    } finally {
      setSaving(null);
    }
  };

  const cyrillic = hasCyrillic(query);
  return (
    <>
      <div className="flex flex-col gap-2.5 px-3 pb-2.5">
        <InputGroup>
          <InputGroupAddon>
            <Icon icon={IconSearch} />
          </InputGroupAddon>
          <InputGroupInput
            autoFocus
            aria-label="Поиск в Iconify"
            placeholder="Название по-английски"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
          {query && (
            <InputGroupAddon align="inline-end">
              <button
                type="button"
                aria-label="Очистить"
                onClick={() => setQuery("")}
                className="flex text-muted-foreground outline-none hover:text-foreground focus-visible:text-foreground"
              >
                <Icon icon={IconX} className="size-4" />
              </button>
            </InputGroupAddon>
          )}
        </InputGroup>
        {(asked ? words : EXAMPLES).length > 0 && !cyrillic && (
          <div className="flex flex-wrap gap-1">
            {(asked ? words : EXAMPLES).map((word, i) => (
              <button
                key={word}
                type="button"
                onClick={() => setQuery(word)}
                className={cn(
                  "flex h-5.5 items-center rounded-full px-2 text-[11.5px] outline-none focus-visible:ring-2 focus-visible:ring-ring/50",
                  asked && i === 0
                    ? "bg-primary/12 font-medium text-primary hover:bg-primary/18"
                    : "bg-muted text-muted-foreground hover:text-foreground",
                )}
              >
                {word}
              </button>
            ))}
          </div>
        )}
        {result && result.icons.length > 0 && (
          <div className="flex gap-1.5">
            <Select items={setItems} value={set} onValueChange={(value) => setSet(String(value))}>
              <SelectTrigger aria-label="Набор иконок" className="min-w-0 flex-1 text-[12.5px]">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectGroup>
                  {setItems.map((item) => (
                    <SelectItem key={item.value} value={item.value}>
                      {item.label}
                    </SelectItem>
                  ))}
                </SelectGroup>
              </SelectContent>
            </Select>
            <Segmented
              label="Цвет"
              className="w-auto"
              itemClassName="px-2 text-[12.5px]"
              value={[tone]}
              disabled={false}
              onChange={([next]) => {
                setTone((next ?? "all") as Tone);
                setShown(PAGE);
              }}
              items={[
                { value: "all", label: "Все", content: "Все" },
                { value: "color", label: "Цветные", content: "Цветные" },
                { value: "mono", label: "Моно", content: "Моно" },
              ]}
            />
          </div>
        )}
      </div>
      <div className="flex max-h-72 flex-col overflow-y-auto">
        {cyrillic ? (
          <Note>
            Iconify ищет по-английски: например, «database» вместо «база данных», «server» вместо
            «сервер».
          </Note>
        ) : !asked ? (
          <Note>
            Введите название технологии или предмета — найдём среди 200+ открытых наборов.
          </Note>
        ) : search.isPending && search.fetchStatus !== "idle" ? (
          <div className="grid grid-cols-6 gap-1 px-3 pt-2 pb-3">
            {Array.from({ length: 12 }, (_, i) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: placeholders
              <Skeleton key={i} className="h-11.5 rounded-lg" />
            ))}
          </div>
        ) : search.isError ? (
          <Note>Iconify сейчас недоступен. Проверьте интернет или загрузите картинку файлом.</Note>
        ) : asked.length < 2 ? (
          <Note>Ещё хотя бы одну букву.</Note>
        ) : found.length === 0 ? (
          <Note>Ничего не найдено. Попробуйте другое слово или уберите фильтры.</Note>
        ) : (
          <>
            <div className="flex items-center justify-between px-3 text-[11px] text-muted-foreground">
              <span className="font-semibold">Найдено {found.length}</span>
              <span>наведите — набор и лицензия</span>
            </div>
            <ul className="grid grid-cols-6 gap-1 px-3 pt-2 pb-2.5">
              {found.slice(0, shown).map((id) => {
                const prefix = id.split(":")[0] ?? "";
                const info = result?.sets[prefix];
                const asset = byName.get(id);
                const on = asset !== undefined && picked.includes(asset);
                return (
                  <li key={id}>
                    <Tooltip>
                      <TooltipTrigger
                        render={
                          <button
                            type="button"
                            aria-label={id}
                            aria-pressed={on}
                            disabled={saving !== null}
                            onClick={() => void pick(id)}
                            className={cn(
                              "relative flex h-11.5 w-full items-center justify-center rounded-lg outline-none hover:bg-accent hover:shadow-[inset_0_0_0_1px_var(--border)] focus-visible:ring-2 focus-visible:ring-ring/50 disabled:cursor-progress",
                              on && "bg-primary/10 ring-[1.5px] ring-ring hover:bg-primary/10",
                            )}
                          />
                        }
                      >
                        <img
                          src={iconUrl(id)}
                          alt=""
                          width={26}
                          height={26}
                          loading="lazy"
                          draggable={false}
                          className={cn("size-6.5", saving === id && "opacity-30")}
                        />
                        {saving === id && <Spinner className="absolute size-4" />}
                      </TooltipTrigger>
                      <TooltipContent className="flex flex-col items-start gap-px">
                        <span className="font-medium font-mono text-[11.5px]">{id}</span>
                        <span className="opacity-75">
                          {[info?.name, info?.license, info?.palette ? "цветная" : "моно"]
                            .filter(Boolean)
                            .join(" · ")}
                        </span>
                      </TooltipContent>
                    </Tooltip>
                  </li>
                );
              })}
            </ul>
            {found.length > shown && (
              <button
                type="button"
                onClick={() => setShown((n) => n + PAGE)}
                className="mx-auto mb-2.5 font-medium text-primary text-xs outline-none hover:underline focus-visible:underline"
              >
                Показать ещё {Math.min(PAGE, found.length - shown)}
              </button>
            )}
          </>
        )}
      </div>
      <div className="border-t px-3 py-2 text-[11.5px] text-muted-foreground leading-snug">
        Иконка из Iconify сохранится в иконки проекта и будет работать без интернета.
      </div>
    </>
  );
}

function Note({ children }: { children: React.ReactNode }) {
  return <p className="px-3 pt-1 pb-3 text-[13px] text-muted-foreground">{children}</p>;
}
