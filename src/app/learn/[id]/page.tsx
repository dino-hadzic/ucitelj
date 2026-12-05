import { notFound, redirect } from "next/navigation";
import { DialogueScreen } from "@/components/dialogue/DialogueScreen";
import { currentUser } from "@/server/auth/session";
import { HttpError } from "@/server/http";
import { sessionView } from "@/server/tutor/views";

export default async function SessionPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await currentUser();
  if (!user) redirect("/login");
  const { id } = await params;
  try {
    const view = await sessionView(user.id, id);
    return (
      <main id="main">
        <DialogueScreen key={id} initial={JSON.parse(JSON.stringify(view))} />
      </main>
    );
  } catch (e) {
    if (e instanceof HttpError && e.status === 404) notFound();
    throw e;
  }
}
