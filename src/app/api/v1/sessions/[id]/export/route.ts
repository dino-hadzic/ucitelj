import { NextResponse } from "next/server";
import { exportState } from "@/domain/tutor/export";
import { fail, route } from "@/server/http";
import { loadSnap } from "@/server/tutor/snapshot";

export const GET = route<{ id: string }>(async ({ req, user, params }) => {
  const { snap } = await loadSnap(user.id, params.id);
  if (!snap.skills.length) throw fail(400, "empty", "Nothing to export yet.");
  const { text, data } = exportState(snap);
  if (new URL(req.url).searchParams.get("format") === "json") return { state: data, text };
  return new NextResponse(text, {
    headers: { "content-type": "text/plain; charset=utf-8", "content-disposition": `attachment; filename="ucitelj-${(snap.topic ?? "state").replace(/[^a-z0-9]+/gi, "-").toLowerCase()}.txt"` },
  });
});
