/**
 * Built-in commands from the socratic-tutor skill. Exact phrases are detected deterministically
 * here; natural-language equivalents ("can we make this harder?") are detected by the model via
 * `user_intent` and mapped to the same actions by the engine.
 */
export type CommandName = "show_progress" | "harder" | "easier" | "just_tell_me" | "save_state" | "resume_from" | "pause";

export interface ParsedCommand {
  name: CommandName;
  payload?: string;
}

const EXACT: [RegExp, CommandName][] = [
  [/^\s*\/?(show\s+)?progress\s*[.!]?\s*$/i, "show_progress"],
  [/^\s*\/?harder\s*[.!]?\s*$/i, "harder"],
  [/^\s*\/?easier\s*[.!]?\s*$/i, "easier"],
  [/^\s*\/?just\s+tell\s+me\s*[.!]?\s*$/i, "just_tell_me"],
  [/^\s*\/?save(\s+state)?\s*[.!]?\s*$/i, "save_state"],
  [/^\s*\/?pause\s*[.!]?\s*$/i, "pause"],
];

export function parseCommand(input: string): ParsedCommand | null {
  const resume = input.match(/^\s*\/?resume\s+from\s*:\s*([\s\S]+)$/i);
  if (resume) return { name: "resume_from", payload: resume[1].trim() };
  for (const [re, name] of EXACT) if (re.test(input)) return { name };
  return null;
}
