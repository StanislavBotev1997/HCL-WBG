/**
 * Incremental Server-Sent Events parser.
 *
 * Follows the WHATWG "event stream interpretation" rules:
 *   - lines end with CRLF, LF or CR (a CRLF may be split across chunks);
 *   - a blank line dispatches the buffered event;
 *   - lines starting with ":" are comments;
 *   - "field: value" strips exactly one leading space from the value;
 *   - multiple `data:` lines are joined with "\n";
 *   - an event with no data is not dispatched;
 *   - an incomplete event at end-of-stream is discarded.
 *
 * The parser works on already-decoded strings. Byte → text decoding (including
 * multi-byte UTF-8 sequences split across network chunks) is the caller's job,
 * done with a streaming `TextDecoder`.
 */

export interface SSEMessage {
  /** Event name from the `event:` field; "message" when absent. */
  event: string;
  /** Concatenated `data:` lines. */
  data: string;
  /** Last event id seen on the stream, if any. */
  id?: string;
  /** Reconnection time from a `retry:` field, if any. */
  retry?: number;
}

export class SSEParser {
  private buffer = "";
  private dataLines: string[] = [];
  private eventType = "";
  private lastEventId: string | undefined;
  private retry: number | undefined;
  private skipNextLineFeed = false;
  private isFirstChunk = true;

  constructor(private readonly onMessage: (message: SSEMessage) => void) {}

  /** Feeds a decoded text chunk. May dispatch zero or more messages. */
  feed(chunk: string): void {
    let text = chunk;
    if (this.isFirstChunk && text.length > 0) {
      this.isFirstChunk = false;
      if (text.charCodeAt(0) === 0xfeff) text = text.slice(1); // BOM
    }
    // A CR at the end of the previous chunk may be the first half of CRLF.
    if (this.skipNextLineFeed && text.startsWith("\n")) text = text.slice(1);
    this.skipNextLineFeed = false;

    this.buffer += text;

    let lineStart = 0;
    for (let i = 0; i < this.buffer.length; i++) {
      const char = this.buffer[i];
      if (char !== "\n" && char !== "\r") continue;

      const line = this.buffer.slice(lineStart, i);
      if (char === "\r") {
        if (i + 1 < this.buffer.length) {
          if (this.buffer[i + 1] === "\n") i++;
        } else {
          this.skipNextLineFeed = true;
        }
      }
      lineStart = i + 1;
      this.processLine(line);
    }
    this.buffer = this.buffer.slice(lineStart);
  }

  /**
   * Signals end of stream. Per the spec, a trailing event that was not
   * terminated by a blank line is discarded rather than dispatched.
   */
  end(): void {
    this.buffer = "";
    this.resetEvent();
  }

  private processLine(line: string): void {
    if (line === "") {
      this.dispatch();
      return;
    }
    if (line.startsWith(":")) return; // comment / keep-alive

    const colon = line.indexOf(":");
    let field: string;
    let value: string;
    if (colon === -1) {
      field = line;
      value = "";
    } else {
      field = line.slice(0, colon);
      value = line.slice(colon + 1);
      if (value.startsWith(" ")) value = value.slice(1);
    }

    switch (field) {
      case "event":
        this.eventType = value;
        break;
      case "data":
        this.dataLines.push(value);
        break;
      case "id":
        if (!value.includes("\u0000")) this.lastEventId = value;
        break;
      case "retry":
        if (/^\d+$/.test(value)) this.retry = Number(value);
        break;
      default:
        // Unknown fields are ignored.
        break;
    }
  }

  private dispatch(): void {
    if (this.dataLines.length === 0) {
      this.resetEvent();
      return;
    }
    const message: SSEMessage = {
      event: this.eventType || "message",
      data: this.dataLines.join("\n"),
    };
    if (this.lastEventId !== undefined) message.id = this.lastEventId;
    if (this.retry !== undefined) message.retry = this.retry;
    this.resetEvent();
    this.onMessage(message);
  }

  private resetEvent(): void {
    this.dataLines = [];
    this.eventType = "";
  }
}
