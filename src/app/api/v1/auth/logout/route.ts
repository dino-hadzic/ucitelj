import { destroyAuthSession } from "@/server/auth/session";
import { publicRoute } from "@/server/http";

export const POST = publicRoute(async () => {
  await destroyAuthSession();
  return { ok: true };
}, { name: "auth.logout" });
