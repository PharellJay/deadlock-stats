import { useQuery } from "@tanstack/react-query";
import { z } from "zod";
import { ApiCallError, apiGet } from "./api";

/** `GET /v1/info/health`: one flag per service behind deadlock-api.com. */
const healthSchema = z.object({ services: z.record(z.string(), z.boolean()) }).loose();

export type ApiHealth = { state: "up" } | { state: "degraded"; down: string[] } | { state: "unreachable" };

/** Errors that may be the API's or the connection's fault: no answer at all, or a server error. */
export function needsHealthCheck(error: unknown): boolean {
  return error instanceof ApiCallError && (error.status == null || error.status >= 500);
}

/** Asks the API how it is, but only while a request failed in a way that could be its fault. */
export function useApiHealth(enabled: boolean) {
  return useQuery<ApiHealth>({
    queryKey: ["api-health"],
    enabled,
    staleTime: 60_000,
    retry: false,
    queryFn: async () => {
      try {
        const { services } = await apiGet("/v1/info/health", healthSchema);
        const down = Object.entries(services)
          .filter(([, ok]) => !ok)
          .map(([name]) => name);
        return down.length ? { state: "degraded", down } : { state: "up" };
      } catch (error) {
        if (error instanceof ApiCallError && error.status == null) return { state: "unreachable" };
        return { state: "degraded", down: [] };
      }
    },
  });
}

/** One sentence on whose fault a failed request is, or null when the API itself is fine. */
export function healthText(health: ApiHealth | undefined): string | null {
  if (!health || health.state === "up") return null;
  if (health.state === "unreachable") return "Deadlock Stats cannot reach deadlock-api.com. Check your internet connection or firewall.";
  return "deadlock-api.com has a problem on its side right now, not your connection. Try again in a few minutes.";
}
