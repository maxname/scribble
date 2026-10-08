import { cn } from "cn";
import type { ReactNode } from "react";

// The «scribble» wordmark: a violet diamond and the name in Space Grotesk.
// `size` is the font size in px; the diamond scales with it.
export function Wordmark({ size = 17, className }: { size?: number; className?: string }) {
  const diamond = Math.round(size * 0.45);
  return (
    <span
      className={cn(
        "flex shrink-0 items-center font-display font-semibold tracking-[-0.02em]",
        className,
      )}
      style={{ fontSize: size, gap: Math.round(size / 3) }}
    >
      <span
        aria-hidden
        className="rotate-45 bg-primary"
        style={{ width: diamond, height: diamond, borderRadius: Math.max(2, diamond / 4) }}
      />
      scribble
    </span>
  );
}

// A centred message for a whole area: 404, a lost page, a closed project.
export function StateScreen({
  media,
  title,
  description,
  action,
}: {
  media: ReactNode;
  title: string;
  description?: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div className="flex h-full items-center justify-center p-6">
      <div className="flex max-w-sm flex-col items-center gap-2.5 text-center">
        {media}
        <h1 role="alert" className="font-semibold text-lg">
          {title}
        </h1>
        {description && (
          <p className="mb-2 text-pretty text-muted-foreground text-[13px]">{description}</p>
        )}
        {action}
      </div>
    </div>
  );
}

// The icon tile above a StateScreen title.
export function StateIcon({ children }: { children: ReactNode }) {
  return (
    <div className="mb-1.5 flex size-12 items-center justify-center rounded-xl bg-muted text-muted-foreground [&_svg]:size-5.5">
      {children}
    </div>
  );
}
