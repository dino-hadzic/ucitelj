import Link from "next/link";

export const metadata = { title: "Privacy — Učitelj" };

export default function Privacy() {
  return (
    <main id="main" className="mx-auto max-w-2xl space-y-4 px-4 py-10 font-dialogue">
      <h1 className="text-2xl" style={{ color: "var(--c-accent)", fontFamily: "var(--font-ui)" }}>Privacy</h1>
      <p>This page explains, plainly, what the application stores and where your words go.</p>
      <h2 className="px-label pt-2">Your API keys</h2>
      <ul className="list-disc space-y-1 pl-6">
        <li>Keys you enter are sent once to this server (over HTTPS when it is served over HTTPS) and encrypted at rest (AES-256-GCM, bound to your account).</li>
        <li>They are never sent back to your browser, never stored in browser storage, and never written to logs. You only ever see a masked hint.</li>
        <li>All AI requests are made from the server. Deleting a connection permanently deletes its encrypted key.</li>
      </ul>
      <h2 className="px-label pt-2">Your learning data</h2>
      <ul className="list-disc space-y-1 pl-6">
        <li>We store your sessions: skill maps, mastery levels, the evidence behind each level change, misconceptions and the conversation transcript — so you can resume.</li>
        <li>Your messages are sent to the AI provider <em>you</em> configured, under that provider&apos;s own terms and retention policy.</li>
        <li>Learner text is not written to application logs.</li>
        <li>You can export any session, delete any session, or delete your account (which deletes everything) from Settings.</li>
      </ul>
      <h2 className="px-label pt-2">Cookies</h2>
      <p>One strictly necessary, httpOnly session cookie keeps you signed in. No analytics or advertising trackers.</p>
      <p className="pt-4"><Link href="/" className="underline">Back</Link></p>
    </main>
  );
}
