import { cn } from "cn";
import { Kbd } from "@/components/ui/kbd";
import { FRAME_TYPE_INFO, FRAME_TYPES, type FrameType } from "./frame-types";

// A frame type's icon (the design's, stroked in the current colour).
export function FrameTypeIcon({ type, size = 15 }: { type: FrameType; size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.9}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
      className="flex-none"
    >
      <path d={FRAME_TYPE_INFO[type].icon} />
    </svg>
  );
}

// «Новый фрейм»: the frame tool's types. Ones still being built are shown,
// not offered.
export function FrameTypeList({
  current,
  onPick,
}: {
  current: FrameType | null;
  onPick(type: FrameType): void;
}) {
  return (
    <div className="flex w-75 flex-col">
      <div className="flex h-7 items-center px-2 font-semibold text-muted-foreground text-xs">
        Новый фрейм
      </div>
      {FRAME_TYPES.map((type) => {
        const info = FRAME_TYPE_INFO[type];
        return (
          <button
            key={type}
            type="button"
            disabled={!info.ready}
            aria-current={current === type ? "true" : undefined}
            onClick={() => onPick(type)}
            className={cn(
              "flex h-11 items-center gap-2.5 rounded-lg px-2 text-left outline-none focus-visible:bg-accent enabled:hover:bg-accent disabled:cursor-default",
              current === type && "bg-accent",
            )}
          >
            <span
              className={cn(
                "flex size-7 flex-none items-center justify-center rounded-[7px]",
                !info.ready && "opacity-50",
              )}
              style={{ background: info.tint.bg, color: info.tint.fg }}
            >
              <FrameTypeIcon type={type} />
            </span>
            <span className={cn("flex min-w-0 flex-col", !info.ready && "opacity-60")}>
              <span className="font-medium text-[13px]">{info.name}</span>
              <span className="truncate text-[11.5px] text-muted-foreground">{info.hint}</span>
            </span>
            <span className="ml-auto flex-none">
              {type === "schema" ? (
                <Kbd>F</Kbd>
              ) : (
                !info.ready && <span className="text-[11px] text-muted-foreground">скоро</span>
              )}
            </span>
          </button>
        );
      })}
      <div className="mx-0.5 my-1.5 h-px bg-border" />
      <p className="px-2 pt-1 pb-1.5 text-[11.5px] text-muted-foreground leading-snug">
        Тип задаёт инструменты, раскладку и разделы правой панели. Фрейм печатается и экспортируется
        в PNG как лист.
      </p>
    </div>
  );
}
