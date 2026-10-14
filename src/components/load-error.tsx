import { IconAlertTriangle, IconCloudOff, IconRefresh } from "@tabler/icons-react";
import { StateIcon, StateScreen } from "@/components/brand";
import { Icon } from "@/components/icon";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { errorMessage } from "@/lib/notify";

interface LoadErrorProps {
  // What failed: «Не удалось загрузить страницы».
  title: string;
  error: unknown;
  // A retry is under way: the button waits.
  retrying?: boolean;
  onRetry(): void;
}

function RetryButton({ retrying, onRetry }: Pick<LoadErrorProps, "retrying" | "onRetry">) {
  return (
    <Button variant="outline" disabled={retrying} onClick={onRetry}>
      {retrying ? (
        <Spinner data-icon="inline-start" />
      ) : (
        <Icon icon={IconRefresh} data-icon="inline-start" />
      )}
      Повторить
    </Button>
  );
}

// A load that failed, with «Повторить»: centred over a whole area, in the
// style of the other state screens.
export function LoadError({ title, error, retrying, onRetry }: LoadErrorProps) {
  return (
    <StateScreen
      media={
        <StateIcon>
          <Icon icon={IconCloudOff} />
        </StateIcon>
      }
      title={title}
      description={errorMessage(error)}
      action={<RetryButton retrying={retrying} onRetry={onRetry} />}
    />
  );
}

// The same inside a list or a sidebar section.
export function LoadErrorInline({ title, error, retrying, onRetry }: LoadErrorProps) {
  return (
    <div
      role="alert"
      className="flex flex-col items-start gap-2 rounded-lg border border-dashed px-2.5 py-2"
    >
      <div className="flex flex-col gap-0.5">
        <span className="flex items-center gap-1.5 font-medium text-[13px]">
          <Icon icon={IconAlertTriangle} className="size-3.5 shrink-0 text-destructive" />
          {title}
        </span>
        <span className="text-pretty text-muted-foreground text-xs">{errorMessage(error)}</span>
      </div>
      <RetryButton retrying={retrying} onRetry={onRetry} />
    </div>
  );
}
