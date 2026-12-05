import { route } from "@/server/http";
import { pauseSession } from "@/server/tutor/service";

export const POST = route<{ id: string }>(async ({ user, params }) => ({ session: await pauseSession(user.id, params.id) }));
