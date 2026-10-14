// «Иконка»: how one icon of a block looks — a badge (shape, colour), the
// glyph's colour (single-colour icons) and share of the badge, the block's
// icon size; applied to this block or every block on the page with the icon.
import { IconCheck, IconX } from "@tabler/icons-react";
import { useQuery } from "@tanstack/react-query";
import { cn } from "cn";
import { type CSSProperties, type ReactNode, useEffect, useRef } from "react";
import { useAssets, useAssetUrl } from "@/api/queries";
import { Icon } from "@/components/icon";
import { Button } from "@/components/ui/button";
import {
  BADGE_FILL,
  ICON_SCALE_MAX,
  ICON_SCALE_MIN,
  type IconBadge,
  type IconLook,
  PLAIN_LOOK,
} from "./icon-look";
import { urlTone } from "./image-tone";
import { FieldLabel, Segmented, Stepper } from "./StylePanel";
import {
  ICON_SIZE_MAX,
  ICON_SIZE_MIN,
  type NodeStyle,
  resolveColor,
  resolveTextColor,
  toCss,
} from "./style";

const BADGE_COLORS = ["#1e3a6e", "#14532d", "#7c3a0e", "#7f1d1d", "#4c1d95", BADGE_FILL, "#ffffff"];
const GLYPH_COLORS = ["#ffffff", BADGE_FILL, "#57504b", "#1e3a6e"];

const BADGE_NAMES: Record<IconBadge, string> = {
  none: "Нет",
  circle: "Круг",
  rounded: "Скруглённый квадрат",
  square: "Квадрат",
  diamond: "Ромб",
};

// CSS for a badge of `size` px.
function badgeCss(look: IconLook, size: number): CSSProperties {
  if (look.badge === "none") return { width: size, height: size };
  return {
    width: size,
    height: size,
    background: look.fill ?? BADGE_FILL,
    borderRadius: look.badge === "circle" ? "999px" : look.badge === "rounded" ? size * 0.25 : 0,
    clipPath: look.badge === "diamond" ? "polygon(50% 0, 100% 50%, 50% 100%, 0 50%)" : undefined,
    boxShadow: look.badge === "diamond" ? undefined : "0 0 0 1px rgb(40 33 29 / .08)",
  };
}

function glyphShare(look: IconLook): number {
  return look.badge === "none" ? 1 : (look.scale / 100) * (look.badge === "diamond" ? 0.75 : 1);
}

// The icon as it will look: on its badge, recoloured with a CSS mask.
function IconPreview({ url, look, size }: { url?: string; look: IconLook; size: number }) {
  const glyph = Math.round(size * glyphShare(look));
  return (
    <span className="flex shrink-0 items-center justify-center" style={badgeCss(look, size)}>
      {url &&
        (look.color ? (
          <span
            style={{
              width: glyph,
              height: glyph,
              background: look.color,
              mask: `url("${url}") center / contain no-repeat`,
            }}
          />
        ) : (
          <img
            src={url}
            alt=""
            draggable={false}
            className="object-contain"
            width={glyph}
            height={glyph}
          />
        ))}
    </span>
  );
}

export function IconSettings({
  projectId,
  assetId,
  look: stored,
  uses,
  iconSize,
  block,
  onLook,
  onSize,
  everywhere,
  onEverywhere,
  onReplace,
  onSaveStyle,
  onClose,
}: {
  projectId: string;
  assetId: string;
  look: IconLook | undefined;
  // How many blocks on the page show this icon.
  uses: number;
  iconSize: number;
  // The block, for the preview.
  block: { style: NodeStyle; text: string };
  onLook(look: IconLook | null): void;
  onSize(size: number): void;
  everywhere: boolean;
  onEverywhere(on: boolean): void;
  onReplace(): void;
  onSaveStyle(look: IconLook): void;
  onClose(): void;
}) {
  const look = stored ?? PLAIN_LOOK;
  const url = useAssetUrl(projectId, assetId);
  const asset = useAssets(projectId).data?.find((a) => a.id === assetId);
  const tone = useQuery({
    queryKey: ["icon-tone", assetId],
    queryFn: () => urlTone(url ?? ""),
    enabled: !!url,
    staleTime: Number.POSITIVE_INFINITY,
  }).data;
  const mono = tone?.mono ?? false;
  // A colour carried over to a multicoloured icon (by «Заменить») would turn
  // it into a silhouette: it goes.
  const dropped = useRef("");
  useEffect(() => {
    if (tone && !tone.mono && stored?.color && dropped.current !== assetId) {
      dropped.current = assetId;
      const { color: _, ...rest } = stored;
      onLook(rest);
    }
  }, [tone, stored, onLook, assetId]);
  const set = (patch: Partial<IconLook>) => onLook({ ...look, ...patch });
  const pickFill = (fill: string) =>
    set({ fill, badge: look.badge === "none" ? "circle" : look.badge });

  const { style } = block;
  const [title = "", caption = ""] = block.text.split("\n");
  return (
    <div className="flex flex-col text-[13px]">
      <div className="flex items-center gap-2 px-3 pt-3">
        <span className="flex-1 font-semibold">Иконка</span>
        <button
          type="button"
          onClick={onReplace}
          className="font-medium text-primary text-xs outline-none hover:underline focus-visible:underline"
        >
          Заменить
        </button>
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label="Закрыть"
          onClick={onClose}
          className="-mr-1"
        >
          <Icon icon={IconX} />
        </Button>
      </div>
      <div className="truncate px-3 pt-0.5 font-mono text-[11.5px] text-muted-foreground">
        {asset?.name.replace(/\.(svg|png)$/i, "") ?? "…"}
        {tone && (mono ? " · моно" : " · цветная")}
      </div>

      {/* On the canvas' paper, as the block will look (print colours). */}
      <div className="mx-3 mt-2.5 flex flex-col items-center gap-3 rounded-[10px] border bg-document p-3.5">
        <IconPreview url={url} look={look} size={72} />
        <div
          className="flex h-13 w-full max-w-59 items-center gap-2 px-2.5"
          style={{
            background:
              style.fillStyle === "none"
                ? "transparent"
                : toCss(resolveColor(style.fillColor, false)),
            border:
              style.strokeStyle === "none"
                ? undefined
                : `1px solid ${toCss(resolveColor(style.strokeColor, false))}`,
            borderRadius: Math.min(style.radius, 12),
            color: toCss(resolveTextColor(style, false)),
          }}
        >
          <IconPreview url={url} look={look} size={24} />
          <div className="flex min-w-0 flex-col gap-px">
            <span className="truncate font-semibold text-[11.5px]">{title || "Блок"}</span>
            {caption && <span className="truncate text-[10px] opacity-72">{caption}</span>}
          </div>
        </div>
      </div>

      <div className="flex flex-col gap-3 p-3">
        <Group label="Подложка">
          <Segmented
            label="Подложка"
            value={[look.badge]}
            disabled={false}
            onChange={([badge]) => badge && set({ badge: badge as IconBadge })}
            items={(Object.keys(BADGE_NAMES) as IconBadge[]).map((badge) => ({
              value: badge,
              label: BADGE_NAMES[badge],
              content: <BadgeGlyph badge={badge} />,
            }))}
          />
        </Group>

        <Group
          label="Фон подложки"
          action={
            <button
              type="button"
              disabled={!tone?.main}
              onClick={() => tone?.main && pickFill(tone.main)}
              className="font-medium text-[11px] text-primary outline-none hover:underline focus-visible:underline disabled:pointer-events-none disabled:opacity-40"
            >
              Из иконки
            </button>
          }
        >
          <div className="flex items-center gap-1.5">
            <Swatch
              label="Нет"
              none
              on={look.badge === "none"}
              onClick={() => set({ badge: "none" })}
            />
            {[
              ...(tone?.main && !BADGE_COLORS.includes(tone.main) ? [tone.main] : []),
              ...BADGE_COLORS,
            ].map((color) => (
              <Swatch
                key={color}
                label={color === tone?.main ? "Цвет иконки" : color}
                color={color}
                on={look.badge !== "none" && (look.fill ?? BADGE_FILL) === color}
                onClick={() => pickFill(color)}
              />
            ))}
          </div>
        </Group>

        <Group label="Цвет иконки">
          <div className="flex items-center gap-1.5">
            <Segmented
              label="Цвет иконки"
              className="w-auto"
              itemClassName="px-2 text-[12.5px]"
              value={[look.color ? "own" : "source"]}
              disabled={!mono}
              onChange={([next]) =>
                next === "own"
                  ? set({ color: look.badge === "none" ? BADGE_FILL : "#ffffff" })
                  : onLook({
                      badge: look.badge,
                      scale: look.scale,
                      ...(look.fill && { fill: look.fill }),
                    })
              }
              items={[
                { value: "source", label: "Исходный", content: "Исходный" },
                { value: "own", label: "Свой", content: "Свой" },
              ]}
            />
            <div className="flex-1" />
            {GLYPH_COLORS.map((color) => (
              <Swatch
                key={color}
                label={color}
                color={color}
                disabled={!mono}
                on={look.color === color}
                onClick={() => set({ color })}
              />
            ))}
          </div>
          {tone && !mono && (
            <span className="text-[11px] text-muted-foreground leading-snug">
              Цветную иконку перекрасить нельзя — только подложку.
            </span>
          )}
        </Group>

        <div className="flex gap-3">
          <Group label="Размер" className="flex-1">
            <Stepper
              label="Размер иконок блока"
              value={iconSize}
              unit="px"
              min={ICON_SIZE_MIN}
              max={ICON_SIZE_MAX}
              increment={2}
              disabled={false}
              onChange={onSize}
            />
          </Group>
          <Group label="Иконка в подложке" className="flex-1">
            <Stepper
              label="Иконка в подложке"
              value={look.scale}
              unit="%"
              min={ICON_SCALE_MIN}
              max={ICON_SCALE_MAX}
              increment={5}
              disabled={look.badge === "none"}
              onChange={(scale) => set({ scale })}
            />
          </Group>
        </div>

        {uses > 1 && (
          <label className="flex cursor-pointer items-center gap-2.5 text-[12.5px]">
            <input
              type="checkbox"
              className="peer sr-only"
              checked={everywhere}
              onChange={(event) => onEverywhere(event.target.checked)}
            />
            <span className="flex size-4 shrink-0 items-center justify-center rounded border border-input text-primary-foreground peer-checked:border-primary peer-checked:bg-primary peer-focus-visible:ring-2 peer-focus-visible:ring-ring/50">
              {everywhere && <Icon icon={IconCheck} className="size-3" stroke={3} />}
            </span>
            Применить ко всем блокам с этой иконкой · {uses}
          </label>
        )}
      </div>

      <div className="flex items-center justify-between border-t px-3 py-2 text-xs">
        <button
          type="button"
          onClick={() => onLook(null)}
          className="text-muted-foreground outline-none hover:text-foreground focus-visible:text-foreground"
        >
          Сбросить
        </button>
        <button
          type="button"
          onClick={() => onSaveStyle(look)}
          className="font-medium text-primary outline-none hover:underline focus-visible:underline"
        >
          Сохранить как стиль иконок
        </button>
      </div>
    </div>
  );
}

function Group({
  label,
  action,
  className,
  children,
}: {
  label: string;
  action?: ReactNode;
  className?: string;
  children: ReactNode;
}) {
  return (
    <div className={cn("flex min-w-0 flex-col gap-1.5", className)}>
      <div className="flex items-center justify-between">
        <FieldLabel className="font-semibold">{label}</FieldLabel>
        {action}
      </div>
      {children}
    </div>
  );
}

function Swatch({
  label,
  color,
  none,
  on,
  disabled,
  onClick,
}: {
  label: string;
  color?: string;
  none?: boolean;
  on: boolean;
  disabled?: boolean;
  onClick(): void;
}) {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      aria-pressed={on}
      disabled={disabled}
      onClick={onClick}
      className={cn(
        "size-5.5 shrink-0 rounded-[5px] border border-[rgb(40_33_29/.14)] outline-none focus-visible:ring-2 focus-visible:ring-ring/50 disabled:opacity-40",
        on && "shadow-[0_0_0_2px_var(--popover),0_0_0_3.5px_var(--ring)]",
      )}
      style={{
        background: none
          ? "linear-gradient(to top right, transparent calc(50% - 1px), #d82c20 calc(50% - 1px), #d82c20 calc(50% + 1px), transparent calc(50% + 1px)), #fff"
          : color,
      }}
    />
  );
}

function BadgeGlyph({ badge }: { badge: IconBadge }) {
  const common = { fill: "none", stroke: "currentColor", strokeWidth: 1.6 };
  return (
    <svg viewBox="0 0 16 16" className="size-4" aria-hidden="true">
      {badge === "none" && (
        <>
          <circle cx="8" cy="8" r="5.5" {...common} strokeDasharray="2 2" />
        </>
      )}
      {badge === "circle" && <circle cx="8" cy="8" r="5.5" {...common} />}
      {badge === "rounded" && <rect x="2.5" y="2.5" width="11" height="11" rx="3" {...common} />}
      {badge === "square" && <rect x="2.5" y="2.5" width="11" height="11" {...common} />}
      {badge === "diamond" && <path d="M8 1.8 14.2 8 8 14.2 1.8 8Z" {...common} />}
    </svg>
  );
}
