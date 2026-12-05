import { currentUser } from "@/server/auth/session";
import { publicRoute } from "@/server/http";

export const GET = publicRoute(async () => ({ user: await currentUser() }), { name: "auth.me" });
