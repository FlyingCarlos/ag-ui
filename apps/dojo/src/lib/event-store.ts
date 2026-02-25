/**
 * Global in-memory event store for AG-UI events.
 * Uses globalThis to persist across Next.js hot reloads in dev mode.
 */

export interface StoredEvent {
  id: number;
  timestamp: string;
  type: string;
  data: Record<string, unknown>;
}

type EventListener = (event: StoredEvent) => void;

class EventStore {
  private events: StoredEvent[] = [];
  private nextId = 1;
  private maxEvents = 2000;
  private listeners: Set<EventListener> = new Set();

  push(event: Record<string, unknown>) {
    const { type, timestamp, ...rest } = event;
    const stored: StoredEvent = {
      id: this.nextId++,
      timestamp: (timestamp as string) || new Date().toISOString(),
      type: String(type ?? "UNKNOWN"),
      data: rest,
    };

    this.events.push(stored);

    // Trim old events
    if (this.events.length > this.maxEvents) {
      this.events = this.events.slice(-this.maxEvents);
    }

    // Notify listeners
    for (const listener of this.listeners) {
      try {
        listener(stored);
      } catch {
        // ignore listener errors
      }
    }
  }

  getEvents(sinceId = 0): StoredEvent[] {
    return this.events.filter((e) => e.id > sinceId);
  }

  clear() {
    this.events = [];
  }

  subscribe(listener: EventListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  get length() {
    return this.events.length;
  }
}

// Persist across Next.js hot reloads via globalThis
const globalForEventStore = globalThis as typeof globalThis & {
  __aguiEventStore?: EventStore;
};

if (!globalForEventStore.__aguiEventStore) {
  globalForEventStore.__aguiEventStore = new EventStore();
}

export const eventStore: EventStore = globalForEventStore.__aguiEventStore;
