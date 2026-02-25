import {
  CopilotRuntime,
  ExperimentalEmptyAdapter,
  copilotRuntimeNextJSAppRouterEndpoint,
} from "@copilotkit/runtime";
import { NextRequest } from "next/server";

import { agentsIntegrations } from "@/agents";
import { IntegrationId } from "@/menu";
import { eventStore } from "@/lib/event-store";

export async function POST(request: NextRequest) {
  const integrationId = request.url.split("/").pop() as IntegrationId;

  const getAgents = agentsIntegrations[integrationId];
  if (!getAgents) {
    return new Response("Integration not found", { status: 404 });
  }

  const agents = await getAgents();

  // Attach event subscribers to capture AG-UI events for the event log panel.
  // Use a Set to avoid duplicate subscriptions when the same agent instance is
  // shared across multiple features (e.g. agno, langchain).
  const subscribedAgents = new Set<unknown>();
  for (const [featureId, agent] of Object.entries(agents)) {
    if (
      agent &&
      typeof (agent as any).subscribe === "function" &&
      !subscribedAgents.has(agent)
    ) {
      subscribedAgents.add(agent);
      try {
        (agent as any).subscribe({
          onEvent({
            event,
          }: {
            event: Record<string, unknown>;
          }) {
            eventStore.push({
              ...event,
              _integration: integrationId,
              _feature: featureId,
            });
          },
        });
      } catch {
        // Some agents may not support subscribe — skip silently
      }
    }
  }

  const runtime = new CopilotRuntime({
    // @ts-ignore for now
    agents,
  });
  const { handleRequest } = copilotRuntimeNextJSAppRouterEndpoint({
    runtime,
    serviceAdapter: new ExperimentalEmptyAdapter(),
    endpoint: `/api/copilotkit/${integrationId}`,
  });

  return handleRequest(request);
}
