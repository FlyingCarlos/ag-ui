import { eventStore } from "@/lib/event-store";

/**
 * SSE endpoint that streams AG-UI events to the client in real-time.
 *
 * GET /api/agui-events?sinceId=0  → SSE stream
 * DELETE /api/agui-events          → clear event buffer
 */

export async function GET(request: Request) {
  const url = new URL(request.url);
  const sinceId = parseInt(url.searchParams.get("sinceId") || "0", 10);

  const encoder = new TextEncoder();

  const stream = new ReadableStream({
    start(controller) {
      // Send any events that already exist since the given ID
      const existing = eventStore.getEvents(sinceId);
      for (const event of existing) {
        controller.enqueue(
          encoder.encode(`data: ${JSON.stringify(event)}\n\n`),
        );
      }

      // Subscribe to new events
      const unsubscribe = eventStore.subscribe((event) => {
        try {
          controller.enqueue(
            encoder.encode(`data: ${JSON.stringify(event)}\n\n`),
          );
        } catch {
          unsubscribe();
        }
      });

      // Clean up on client disconnect
      request.signal.addEventListener("abort", () => {
        unsubscribe();
        try {
          controller.close();
        } catch {
          // already closed
        }
      });
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
    },
  });
}

export async function DELETE() {
  eventStore.clear();
  return Response.json({ ok: true });
}
