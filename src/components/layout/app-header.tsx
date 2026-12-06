import { Globe2, RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";

interface AppHeaderProps {
  /** Shown once there is work that can be discarded. */
  onStartOver?: () => void;
}

export function AppHeader({ onStartOver }: AppHeaderProps) {
  return (
    <header className="border-b bg-card/80 backdrop-blur supports-[backdrop-filter]:bg-card/70">
      <div className="mx-auto flex h-16 w-full max-w-5xl items-center justify-between gap-4 px-4 sm:px-6">
        <div className="flex items-center gap-3">
          <div
            aria-hidden="true"
            className="flex size-9 items-center justify-center rounded-lg bg-primary text-primary-foreground shadow-sm"
          >
            <Globe2 className="size-5" strokeWidth={1.75} />
          </div>
          <div className="leading-tight">
            <p className="text-[0.95rem] font-semibold tracking-tight">Regional Insights</p>
            <p className="text-xs text-muted-foreground">Country &amp; Regional Analysis</p>
          </div>
        </div>
        {onStartOver ? (
          <Button variant="ghost" size="sm" onClick={onStartOver}>
            <RotateCcw aria-hidden="true" />
            New analysis
          </Button>
        ) : null}
      </div>
    </header>
  );
}
