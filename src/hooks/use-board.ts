import { useCallback, useEffect, useRef, useState } from "react";
import { BAUD_RATE } from "@/lib/board";

// Minimal Web Serial shapes; the DOM typings do not include them.
interface SerialPortLike {
  open(options: { baudRate: number }): Promise<void>;
  close(): Promise<void>;
  readable: ReadableStream<Uint8Array> | null;
  writable: WritableStream<Uint8Array> | null;
}
interface SerialLike {
  requestPort(): Promise<SerialPortLike>;
}

export type BoardStatus = "checking" | "unsupported" | "disconnected" | "connecting" | "connected";

function getSerial(): SerialLike | undefined {
  return (navigator as Navigator & { serial?: SerialLike }).serial;
}

export function useBoard(onLine: (line: string) => void) {
  const [status, setStatus] = useState<BoardStatus>("checking");
  const [error, setError] = useState<string | null>(null);
  const onLineRef = useRef(onLine);
  onLineRef.current = onLine;
  const portRef = useRef<SerialPortLike | null>(null);
  const writerRef = useRef<WritableStreamDefaultWriter<Uint8Array> | null>(null);
  const readerRef = useRef<ReadableStreamDefaultReader<Uint8Array> | null>(null);

  useEffect(() => {
    setStatus(getSerial() ? "disconnected" : "unsupported");
  }, []);

  const disconnect = useCallback(async () => {
    const reader = readerRef.current;
    const writer = writerRef.current;
    const port = portRef.current;
    readerRef.current = null;
    writerRef.current = null;
    portRef.current = null;
    try {
      await reader?.cancel();
      writer?.releaseLock();
      await port?.close();
    } catch {
      // The cable was already pulled out.
    }
    setStatus((current) => (current === "unsupported" ? current : "disconnected"));
  }, []);

  const connect = useCallback(async () => {
    const serial = getSerial();
    if (!serial) return;
    setError(null);
    setStatus("connecting");
    try {
      const port = await serial.requestPort();
      await port.open({ baudRate: BAUD_RATE });
      if (!port.readable || !port.writable) throw new Error("Port is not readable");
      portRef.current = port;
      writerRef.current = port.writable.getWriter();
      const reader = port.readable.getReader();
      readerRef.current = reader;
      setStatus("connected");

      void (async () => {
        const decoder = new TextDecoder();
        let buffer = "";
        try {
          for (;;) {
            const { value, done } = await reader.read();
            if (done) break;
            buffer += decoder.decode(value, { stream: true });
            const lines = buffer.split("\n");
            buffer = lines.pop() ?? "";
            for (const line of lines) onLineRef.current(line);
          }
        } catch {
          setError("The board stopped answering. Check the cable and connect again.");
        } finally {
          reader.releaseLock();
          if (portRef.current === port) void disconnect();
        }
      })();
    } catch (cause) {
      setStatus("disconnected");
      const name = cause instanceof Error ? cause.name : "";
      if (name === "NotFoundError") return; // The user closed the picker.
      setError(
        name === "SecurityError"
          ? "This window is not allowed to use USB. Open the app in its own browser tab and try again."
          : "Could not open the board. Close any other program using it, such as the Arduino Serial Monitor, and try again.",
      );
    }
  }, [disconnect]);

  const send = useCallback((line: string) => {
    const writer = writerRef.current;
    if (!writer) return;
    writer.write(new TextEncoder().encode(`${line}\n`)).catch(() => {
      setError("Could not send to the board. Check the cable and connect again.");
    });
  }, []);

  useEffect(() => () => void disconnect(), [disconnect]);

  return { status, error, connect, disconnect, send };
}
