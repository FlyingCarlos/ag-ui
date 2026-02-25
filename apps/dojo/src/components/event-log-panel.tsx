"use client";

import React, {
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import { cn } from "@/lib/utils";

/* ------------------------------------------------------------------ */
/*  Types                                                              */
/* ------------------------------------------------------------------ */

interface StoredEvent {
  id: number;
  timestamp: string;
  type: string;
  data: Record<string, unknown>;
}

/* ------------------------------------------------------------------ */
/*  Event‑type colour mapping                                          */
/* ------------------------------------------------------------------ */

const TYPE_COLORS: Record<string, string> = {
  // Run lifecycle
  RUN_STARTED: "text-violet-600 bg-violet-50",
  RUN_FINISHED: "text-violet-600 bg-violet-50",
  RUN_ERROR: "text-red-600 bg-red-50",

  // Text messages
  TEXT_MESSAGE_START: "text-blue-600 bg-blue-50",
  TEXT_MESSAGE_CONTENT: "text-blue-500 bg-blue-50",
  TEXT_MESSAGE_END: "text-blue-600 bg-blue-50",
  TEXT_MESSAGE_CHUNK: "text-blue-500 bg-blue-50",

  // Tool calls
  TOOL_CALL_START: "text-emerald-600 bg-emerald-50",
  TOOL_CALL_ARGS: "text-emerald-500 bg-emerald-50",
  TOOL_CALL_END: "text-emerald-600 bg-emerald-50",
  TOOL_CALL_CHUNK: "text-emerald-500 bg-emerald-50",
  TOOL_CALL_RESULT: "text-emerald-700 bg-emerald-50",

  // State
  STATE_SNAPSHOT: "text-amber-600 bg-amber-50",
  STATE_DELTA: "text-amber-500 bg-amber-50",

  // Messages snapshot
  MESSAGES_SNAPSHOT: "text-teal-600 bg-teal-50",

  // Activity
  ACTIVITY_SNAPSHOT: "text-cyan-600 bg-cyan-50",
  ACTIVITY_DELTA: "text-cyan-500 bg-cyan-50",

  // Steps
  STEP_STARTED: "text-gray-600 bg-gray-100",
  STEP_FINISHED: "text-gray-600 bg-gray-100",

  // Reasoning / thinking
  REASONING_START: "text-pink-600 bg-pink-50",
  REASONING_MESSAGE_START: "text-pink-500 bg-pink-50",
  REASONING_MESSAGE_CONTENT: "text-pink-500 bg-pink-50",
  REASONING_MESSAGE_END: "text-pink-500 bg-pink-50",
  REASONING_MESSAGE_CHUNK: "text-pink-500 bg-pink-50",
  REASONING_END: "text-pink-600 bg-pink-50",
  REASONING_ENCRYPTED_VALUE: "text-pink-400 bg-pink-50",

  // Legacy thinking events
  THINKING_START: "text-pink-600 bg-pink-50",
  THINKING_END: "text-pink-600 bg-pink-50",
  THINKING_TEXT_MESSAGE_START: "text-pink-500 bg-pink-50",
  THINKING_TEXT_MESSAGE_CONTENT: "text-pink-500 bg-pink-50",
  THINKING_TEXT_MESSAGE_END: "text-pink-500 bg-pink-50",

  // Raw / Custom
  RAW: "text-gray-500 bg-gray-50",
  CUSTOM: "text-indigo-500 bg-indigo-50",
};

function colorFor(type: string) {
  return TYPE_COLORS[type] ?? "text-gray-600 bg-gray-50";
}

/* ------------------------------------------------------------------ */
/*  Compact event data summary                                         */
/* ------------------------------------------------------------------ */

function summarise(event: StoredEvent): string {
  const d = event.data;
  switch (event.type) {
    case "TEXT_MESSAGE_CONTENT":
      return truncate(String(d.delta ?? ""), 120);
    case "TEXT_MESSAGE_START":
      return `role=${d.role ?? "?"} messageId=${truncate(String(d.messageId ?? ""), 20)}`;
    case "TOOL_CALL_START":
      return `${d.toolCallName ?? d.name ?? "?"} id=${truncate(String(d.toolCallId ?? ""), 20)}`;
    case "TOOL_CALL_ARGS":
      return truncate(String(d.delta ?? ""), 120);
    case "TOOL_CALL_RESULT":
      return truncate(String(d.result ?? ""), 120);
    case "STATE_SNAPSHOT":
      return truncate(JSON.stringify(d.snapshot ?? d), 120);
    case "STATE_DELTA":
      return truncate(JSON.stringify(d.delta ?? d), 120);
    case "MESSAGES_SNAPSHOT":
      return `${Array.isArray(d.messages) ? d.messages.length : "?"} messages`;
    case "RUN_ERROR":
      return truncate(String(d.message ?? d.error ?? ""), 120);
    case "STEP_STARTED":
    case "STEP_FINISHED":
      return d.stepName ? String(d.stepName) : "";
    default: {
      // For other events, show a compact JSON of meaningful fields
      const meaningful = Object.fromEntries(
        Object.entries(d).filter(
          ([k]) => !k.startsWith("_") && k !== "rawEvent",
        ),
      );
      const json = JSON.stringify(meaningful);
      return json === "{}" ? "" : truncate(json, 120);
    }
  }
}

function truncate(s: string, max: number) {
  return s.length > max ? s.slice(0, max) + "…" : s;
}

/* ------------------------------------------------------------------ */
/*  EventLogPanel                                                      */
/* ------------------------------------------------------------------ */

const MIN_HEIGHT = 36; // collapsed = just the header bar
const DEFAULT_HEIGHT = 280;
const MAX_HEIGHT_RATIO = 0.7;

export default function EventLogPanel() {
  const [events, setEvents] = useState<StoredEvent[]>([]);
  const [isOpen, setIsOpen] = useState(false);
  const [height, setHeight] = useState(DEFAULT_HEIGHT);
  const [expandedId, setExpandedId] = useState<number | null>(null);
  const [autoScroll, setAutoScroll] = useState(true);
  const [filter, setFilter] = useState("");

  const listRef = useRef<HTMLDivElement>(null);
  const dragging = useRef(false);
  const startY = useRef(0);
  const startH = useRef(0);

  /* ---- SSE subscription ---- */
  useEffect(() => {
    let lastId = 0;
    let es: EventSource | null = null;
    let retryTimer: ReturnType<typeof setTimeout> | null = null;

    function connect() {
      es = new EventSource(`/api/agui-events?sinceId=${lastId}`);

      es.onmessage = (msg) => {
        try {
          const event: StoredEvent = JSON.parse(msg.data);
          lastId = event.id;
          setEvents((prev) => [...prev, event]);
        } catch {
          // ignore parse errors
        }
      };

      es.onerror = () => {
        es?.close();
        // Reconnect after a short delay
        retryTimer = setTimeout(connect, 2000);
      };
    }

    connect();

    return () => {
      es?.close();
      if (retryTimer) clearTimeout(retryTimer);
    };
  }, []);

  /* ---- Auto‑scroll ---- */
  useEffect(() => {
    if (autoScroll && listRef.current) {
      listRef.current.scrollTop = listRef.current.scrollHeight;
    }
  }, [events, autoScroll, isOpen]);

  /* ---- Drag‑to‑resize ---- */
  const onDragStart = useCallback(
    (e: React.MouseEvent) => {
      e.preventDefault();
      dragging.current = true;
      startY.current = e.clientY;
      startH.current = height;

      const onMove = (ev: MouseEvent) => {
        if (!dragging.current) return;
        const maxH = window.innerHeight * MAX_HEIGHT_RATIO;
        const newH = Math.min(
          maxH,
          Math.max(100, startH.current + (startY.current - ev.clientY)),
        );
        setHeight(newH);
      };
      const onUp = () => {
        dragging.current = false;
        document.removeEventListener("mousemove", onMove);
        document.removeEventListener("mouseup", onUp);
      };
      document.addEventListener("mousemove", onMove);
      document.addEventListener("mouseup", onUp);
    },
    [height],
  );

  /* ---- Clear ---- */
  const handleClear = useCallback(() => {
    setEvents([]);
    setExpandedId(null);
    fetch("/api/agui-events", { method: "DELETE" }).catch(() => {});
  }, []);

  /* ---- Filter ---- */
  const filtered = filter
    ? events.filter((e) =>
        e.type.toLowerCase().includes(filter.toLowerCase()),
      )
    : events;

  /* ---- Render ---- */
  return (
    <div
      className="relative flex flex-col border-t border-gray-200 bg-white select-none"
      style={{ height: isOpen ? height : MIN_HEIGHT, minHeight: MIN_HEIGHT }}
    >
      {/* ---- Drag handle ---- */}
      {isOpen && (
        <div
          className="absolute -top-1 left-0 right-0 h-2 cursor-row-resize z-10 hover:bg-blue-200/40"
          onMouseDown={onDragStart}
        />
      )}

      {/* ---- Header bar ---- */}
      <div
        className="flex items-center gap-2 px-3 h-9 shrink-0 border-b border-gray-100 bg-gray-50/80 cursor-pointer"
        onClick={() => setIsOpen((v) => !v)}
      >
        {/* Chevron */}
        <svg
          className={cn(
            "w-3.5 h-3.5 text-gray-500 transition-transform",
            isOpen && "rotate-180",
          )}
          fill="none"
          viewBox="0 0 24 24"
          stroke="currentColor"
          strokeWidth={2.5}
        >
          <path strokeLinecap="round" strokeLinejoin="round" d="M5 15l7-7 7 7" />
        </svg>

        <span className="text-xs font-semibold text-gray-600 tracking-wide uppercase">
          AG-UI Events
        </span>

        <span className="text-[10px] text-gray-400 font-mono">
          ({events.length})
        </span>

        {/* Spacer */}
        <div className="flex-1" />

        {/* Filter input (only when open) */}
        {isOpen && (
          <input
            type="text"
            placeholder="Filter events…"
            value={filter}
            onClick={(e) => e.stopPropagation()}
            onChange={(e) => setFilter(e.target.value)}
            className="text-xs border border-gray-200 rounded px-2 py-0.5 w-40 focus:outline-none focus:ring-1 focus:ring-blue-300 bg-white"
          />
        )}

        {/* Auto‑scroll toggle */}
        {isOpen && (
          <button
            title={autoScroll ? "Auto-scroll ON" : "Auto-scroll OFF"}
            onClick={(e) => {
              e.stopPropagation();
              setAutoScroll((v) => !v);
            }}
            className={cn(
              "text-[10px] px-1.5 py-0.5 rounded font-medium",
              autoScroll
                ? "bg-blue-100 text-blue-700"
                : "bg-gray-100 text-gray-500",
            )}
          >
            ↓ Auto
          </button>
        )}

        {/* Clear button */}
        {isOpen && (
          <button
            onClick={(e) => {
              e.stopPropagation();
              handleClear();
            }}
            className="text-[10px] px-1.5 py-0.5 rounded font-medium bg-gray-100 text-gray-500 hover:bg-red-100 hover:text-red-600"
          >
            Clear
          </button>
        )}
      </div>

      {/* ---- Event list ---- */}
      {isOpen && (
        <div
          ref={listRef}
          className="flex-1 overflow-auto font-mono text-xs leading-5"
          onScroll={() => {
            if (!listRef.current) return;
            const { scrollTop, scrollHeight, clientHeight } = listRef.current;
            // Disable auto-scroll if user scrolls up
            if (scrollHeight - scrollTop - clientHeight > 40) {
              setAutoScroll(false);
            }
          }}
        >
          {filtered.length === 0 && (
            <div className="flex items-center justify-center h-full text-gray-400 text-xs">
              No events yet — interact with an agent to see events here.
            </div>
          )}
          {filtered.map((event) => (
            <div
              key={event.id}
              className={cn(
                "flex items-start gap-2 px-3 py-1 border-b border-gray-50 hover:bg-gray-50/60 cursor-pointer",
                expandedId === event.id && "bg-gray-50",
              )}
              onClick={() =>
                setExpandedId((prev) => (prev === event.id ? null : event.id))
              }
            >
              {/* Timestamp */}
              <span className="text-[10px] text-gray-400 whitespace-nowrap pt-0.5 tabular-nums">
                {formatTime(event.timestamp)}
              </span>

              {/* Event type badge */}
              <span
                className={cn(
                  "inline-block px-1.5 py-0 rounded text-[10px] font-semibold whitespace-nowrap shrink-0",
                  colorFor(event.type),
                )}
              >
                {event.type}
              </span>

              {/* Summary / expanded data */}
              <div className="min-w-0 flex-1">
                {expandedId === event.id ? (
                  <pre className="whitespace-pre-wrap break-all text-[11px] text-gray-700 bg-gray-50 rounded p-2 mt-0.5 mb-1 max-h-60 overflow-auto">
                    {JSON.stringify(event.data, null, 2)}
                  </pre>
                ) : (
                  <span className="text-gray-600 truncate block">
                    {summarise(event)}
                  </span>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/*  Helpers                                                            */
/* ------------------------------------------------------------------ */

function formatTime(iso: string): string {
  try {
    const d = new Date(iso);
    return d.toLocaleTimeString("en-US", {
      hour12: false,
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      fractionalSecondDigits: 3,
    } as Intl.DateTimeFormatOptions);
  } catch {
    return iso;
  }
}
