import { PLANNED_PROVIDERS, PROVIDERS } from "@/server/ai/catalog";
import { env } from "@/server/env";
import { route } from "@/server/http";

export const GET = route(async () => ({
  providers: PROVIDERS.filter((p) => p.protocol !== "mock" || env().ENABLE_MOCK_PROVIDER),
  planned: PLANNED_PROVIDERS,
}));
