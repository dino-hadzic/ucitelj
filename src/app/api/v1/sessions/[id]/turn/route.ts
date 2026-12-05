import { z } from "zod";
import { env } from "@/server/env";
import { body, route } from "@/server/http";
import { handleTurn } from "@/server/tutor/service";

export const maxDuration = 300;

export const POST = route<{ id: string }>(
  async ({ req, user, params }) => {
    const input = await body(req, z.object({ text: z.string().max(8000).nullable(), version: z.number().int().optional() }));
    return handleTurn(user.id, params.id, input.text, input.version);
  },
  { limit: Number(process.env.RATE_LIMIT_TURNS_PER_MINUTE ?? 20) || env().RATE_LIMIT_TURNS_PER_MINUTE, name: "sessions.turn" },
);
