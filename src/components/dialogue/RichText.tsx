/** Minimal safe renderer: ``` fences → <pre>, `inline` → <code>. Everything else is plain text (React-escaped). */
export function RichText({ text }: { text: string }) {
  const parts = text.split(/```(?:[a-z0-9+#-]*)\n?([\s\S]*?)(?:```|$)/gi);
  return (
    <div className="prose-dialogue whitespace-pre-wrap break-words">
      {parts.map((p, i) =>
        i % 2 === 1 ? (
          <pre key={i}>{p.replace(/\n$/, "")}</pre>
        ) : (
          <span key={i}>
            {p.split(/(`[^`\n]+`)/g).map((s, j) => (s.startsWith("`") && s.endsWith("`") && s.length > 2 ? <code key={j}>{s.slice(1, -1)}</code> : s))}
          </span>
        ),
      )}
    </div>
  );
}
