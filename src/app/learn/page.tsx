import { redirect } from "next/navigation";
import { currentUser } from "@/server/auth/session";
import { db } from "@/server/db";
import { createSession } from "@/server/tutor/service";

/** Straight into dialogue: resume the most recent unfinished session, or open a new one. */
export default async function Learn({ searchParams }: { searchParams: Promise<{ new?: string }> }) {
  const user = await currentUser();
  if (!user) redirect("/login");
  const { new: fresh } = await searchParams;
  if (!fresh) {
    const recent = await db.learningSession.findFirst({ where: { userId: user.id, state: { not: "completed" } }, orderBy: { lastActivityAt: "desc" }, select: { id: true } });
    if (recent) redirect(`/learn/${recent.id}`);
  }
  const row = await createSession(user.id, {});
  redirect(`/learn/${row.id}`);
}
