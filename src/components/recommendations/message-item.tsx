import { memo } from "react";
import { AlertTriangle, CircleStop, Sparkles } from "lucide-react";
import { cn } from "@/lib/utils";
import type { ChatMessage } from "@/types";
import { CopyButton } from "./copy-button";
import { MarkdownContent } from "./markdown-content";

interface MessageItemProps {
  message: ChatMessage;
}

/**
 * One turn of the conversation. Memoised on the message object: the reducer
 * only creates a new object for the message that is currently streaming, so
 * earlier messages do not re-render on every token.
 */
export const MessageItem = memo(function MessageItem({ message }: MessageItemProps) {
  if (message.role === "user") {
    // The automatic first request is implied by the page heading.
    if (message.kind === "initial-request") return null;
    return (
      <div className="flex justify-end">
        <div className="max-w-[85%] rounded-2xl rounded-br-md bg-primary px-4 py-2.5 text-[0.9375rem] leading-relaxed whitespace-pre-wrap text-primary-foreground shadow-xs">
          <span className="sr-only">You asked: </span>
          {message.content}
        </div>
      </div>
    );
  }

  const isStreaming = message.status === "streaming";
  const hasContent = message.content.length > 0;

  return (
    <article
      aria-label="AI recommendation"
      aria-busy={isStreaming}
      className={cn(
        "rounded-xl border bg-card shadow-xs",
        message.status === "error" && "border-destructive/30",
      )}
    >
      <div className="flex items-center gap-2 border-b px-5 py-3 sm:px-6">
        <span
          aria-hidden="true"
          className="flex size-6 items-center justify-center rounded-md bg-accent text-primary"
        >
          <Sparkles className="size-3.5" />
        </span>
        <span className="text-sm font-medium">Regional Insights AI</span>
        <MessageStatusLabel status={message.status} />
      </div>

      <div className="px-5 py-5 sm:px-6">
        {hasContent ? (
          <>
            <MarkdownContent content={message.content} />
            {isStreaming ? <span aria-hidden="true" className="streaming-caret" /> : null}
          </>
        ) : isStreaming ? (
          <StreamingPlaceholder />
        ) : (
          <p className="text-sm text-muted-foreground italic">No content was generated.</p>
        )}
      </div>

      {hasContent && !isStreaming ? (
        <div className="flex justify-end border-t px-3 py-2">
          <CopyButton text={message.content} />
        </div>
      ) : null}
    </article>
  );
});

function MessageStatusLabel({ status }: { status: ChatMessage["status"] }) {
  if (status === "streaming") {
    return (
      <span className="ml-auto inline-flex items-center gap-1.5 text-xs text-muted-foreground">
        <span className="relative flex size-2" aria-hidden="true">
          <span className="absolute inline-flex size-full animate-ping rounded-full bg-primary/60" />
          <span className="relative inline-flex size-2 rounded-full bg-primary" />
        </span>
        Generating
      </span>
    );
  }
  if (status === "cancelled") {
    return (
      <span className="ml-auto inline-flex items-center gap-1 text-xs text-muted-foreground">
        <CircleStop aria-hidden="true" className="size-3.5" />
        Stopped — partial response
      </span>
    );
  }
  if (status === "error") {
    return (
      <span className="ml-auto inline-flex items-center gap-1 text-xs text-destructive">
        <AlertTriangle aria-hidden="true" className="size-3.5" />
        Incomplete
      </span>
    );
  }
  return null;
}

function StreamingPlaceholder() {
  return (
    <div className="space-y-3" aria-hidden="true">
      <p className="text-sm text-muted-foreground">Drafting recommendations…</p>
      <div className="h-3 w-11/12 animate-pulse rounded bg-muted" />
      <div className="h-3 w-9/12 animate-pulse rounded bg-muted" />
      <div className="h-3 w-10/12 animate-pulse rounded bg-muted" />
    </div>
  );
}
