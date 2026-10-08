import { cn } from "cn";
import type { ReactNode } from "react";
import { Logo } from "./logo";

// The «scribble» logo (sign + wordmark, the wordmark in the text colour).
// `size` is the old wordmark's font size in px; the logo is scaled to sit
// where that text sat.
export function Wordmark({ size = 17, className }: { size?: number; className?: string }) {
  return <Logo height={Math.round(size * 1.4)} className={cn("shrink-0", className)} />;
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
