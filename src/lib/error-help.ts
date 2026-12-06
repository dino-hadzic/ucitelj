/** Plain-language explanations for every error code the app can show, keyed by `ApiError.code`. */
export type ErrorHelp = { title: string; why: string; fix: string[] };

const AI_SETTINGS = "Open Settings → AI configuration";

const HELP: Record<string, ErrorHelp> = {
  // Connection / server
  network: { title: "Can't reach Učitelj", why: "Your browser couldn't talk to the Učitelj server. It may be stopped, restarting, or your network dropped.", fix: ["Check that Učitelj is still running (the launcher window or terminal is open).", "Reload the page.", "If you use another device, make sure it's on the same network and LAN access is on."] },
  internal: { title: "Unexpected server error", why: "Something failed on the server that it didn't expect. Your saved data is not affected.", fix: ["Try again.", "If it keeps happening, check the server log (launcher → Live log, or the terminal running Učitelj)."] },
  error: { title: "Something went wrong", why: "The request failed without a more specific reason.", fix: ["Try again.", "Reload the page if it keeps happening."] },
  app_crash: { title: "This page crashed", why: "The page hit an error while loading or rendering. Nothing you saved was lost.", fix: ["Press Try again.", "If it keeps happening, reload the page or go back to your sessions."] },
  page_not_found: { title: "Page not found", why: "This address doesn't exist, or the session it pointed to was deleted.", fix: ["Go back to your sessions and pick one from the list."] },
  invalid_input: { title: "Some input isn't valid", why: "The server rejected what was sent because a field is missing, too long, too short, or in the wrong format.", fix: ["Check the fields you filled in and correct the one named in the message."] },
  invalid_json: { title: "Malformed request", why: "The browser sent data the server couldn't read. This usually means an outdated page.", fix: ["Reload the page and try again."] },
  cross_site: { title: "Request blocked for safety", why: "The request came from another website. Učitelj blocks that to stop other sites acting on your behalf.", fix: ["Open Učitelj directly (type its address) instead of through another site."] },
  bad_origin: { title: "Address doesn't match", why: "You opened Učitelj under a different address than the one it is configured for, so it refused the request as a precaution.", fix: ["Open Učitelj at the address the launcher shows.", "If you changed the port or turned LAN access on, restart from the launcher so the address is updated."] },
  unauthenticated: { title: "You're signed out", why: "Your session expired or you signed out in another tab.", fix: ["Sign in again. Your progress is saved."] },
  rate_limited: { title: "Too many requests", why: "Učitelj limits how fast requests can be made, to protect your account (for example against password guessing).", fix: ["Wait a few seconds to a minute, then try again."] },

  // Account
  invalid_credentials: { title: "Wrong email or password", why: "The email and password don't match an account on this server.", fix: ["Check for typos and Caps Lock.", "Accounts are stored on this Učitelj server only. If you set up a new install, create the account again."] },
  email_taken: { title: "Email already registered", why: "An account with this email already exists on this server.", fix: ["Sign in instead.", "Use a different email to create a new account."] },

  // Sessions
  not_found: { title: "Not found", why: "The item no longer exists, perhaps because it was deleted in another tab.", fix: ["Reload the page."] },
  conflict: { title: "Changed somewhere else", why: "This session was updated in another tab or device, so this page is out of date. Nothing was overwritten.", fix: ["Reload the page to continue from the latest state."] },
  busy: { title: "Still answering", why: "The mentor hasn't finished replying to your previous message.", fix: ["Wait for the reply, then send again."] },
  empty: { title: "Nothing to send", why: "There's no content to process yet.", fix: ["Type a message (or start learning) first."] },
  too_long: { title: "Message too long", why: "Messages are limited to 8000 characters so the AI request stays within limits.", fix: ["Shorten the message or split it into parts."] },
  completed: { title: "Course already complete", why: "This course is finished, so there's nothing left to continue.", fix: ["Start a new subject from your sessions."] },
  bad_state: { title: "Saved state can't be restored", why: "The pasted text isn't a complete, valid Učitelj learning state. It may be cut off or edited.", fix: ["Copy the whole saved block again, from the first === line to the end, and paste it unchanged."] },

  // AI setup
  no_provider: { title: "No AI connected", why: "Učitelj needs an AI model to tutor you, and none is set up yet.", fix: [`${AI_SETTINGS} → Add AI provider.`, "Paste an API key (or choose a local server), then press Test."] },
  no_model: { title: "No model chosen", why: "The AI connection exists, but no model is selected for it.", fix: [`${AI_SETTINGS}, type or pick a model, then press Test.`] },
  provider_config: { title: "AI connection is misconfigured", why: "The selected AI connection is missing something it needs, such as a key or endpoint.", fix: [`${AI_SETTINGS} and fix the connection named in the message, then press Test.`] },
  bad_connection: { title: "Unknown AI connection", why: "The chosen AI connection doesn't exist anymore.", fix: [`${AI_SETTINGS} and pick an existing connection.`] },
  unknown_provider: { title: "Unknown provider", why: "That provider isn't supported by this version of Učitelj.", fix: ["Choose another provider, or an OpenAI-compatible endpoint."] },
  base_url_fixed: { title: "Endpoint can't be changed", why: "This provider always uses its official endpoint.", fix: ["Leave the endpoint empty, or choose “OpenAI-compatible” for a custom URL."] },
  base_url_required: { title: "Endpoint URL needed", why: "This provider has no default address, so Učitelj needs to know where to send requests.", fix: ["Enter the base URL, usually ending in /v1 (e.g. http://localhost:11434/v1 for Ollama)."] },
  too_many: { title: "Too many connections", why: "Each account can store up to 25 AI connections.", fix: ["Remove connections you no longer use."] },

  // Errors reported by the AI provider
  ai_auth: { title: "API key rejected", why: "The AI provider says the key is wrong, revoked, or not allowed to use this model.", fix: ["Copy the key again from the provider's dashboard and use Replace key.", "Check the key belongs to the same provider you chose."] },
  ai_quota: { title: "No credit or quota left", why: "The AI provider accepted your key but refuses requests because the account has no paid credit, its free quota is used up, or a spending limit was reached.", fix: ["Open the provider's billing page (e.g. platform.openai.com → Billing) and add credit or raise the limit.", "Wait a few minutes after paying, then press Test again.", "Test can still say Connected: it sends a tiny request, while tutoring reserves credit for much longer replies (OpenRouter refuses a request it can't fully pay for)."] },
  ai_rate_limit: { title: "AI provider is rate-limiting", why: "The AI provider received too many requests in a short time from your account (HTTP 429). New accounts often have low limits.", fix: ["Wait a minute and try again.", "If it never works, check the provider's usage/limits page; a 429 can also mean the account has no credit."] },
  ai_not_found: { title: "Model or endpoint not found", why: "The AI provider doesn't know the model name, or the endpoint URL is wrong.", fix: ["Press List models and pick one from the list.", "For custom endpoints, check the URL (it usually ends in /v1)."] },
  ai_timeout: { title: "AI didn't answer in time", why: "The AI provider took too long to respond. Large or local models can be slow.", fix: ["Try again.", "Use a faster model, or make sure your local model server is running."] },
  ai_network: { title: "Can't reach the AI provider", why: "The Učitelj server couldn't connect to the AI provider's address.", fix: ["Check this computer's internet connection.", "For local servers (Ollama, LM Studio), make sure they are running and the endpoint URL is correct."] },
  ai_server: { title: "AI provider had a problem", why: "The AI provider returned a server error. This is on their side, not yours.", fix: ["Try again in a few minutes.", "Check the provider's status page."] },
  ai_bad_request: { title: "AI provider rejected the request", why: "The provider refused the request format, often because the chosen model doesn't support a feature Učitelj uses.", fix: ["Try a different model.", "Check the server log for the provider's exact reason."] },
  ai_invalid_output: { title: "Unusable reply from the model", why: "The model's answer was empty or didn't follow the tutoring format. Nothing in your session was changed.", fix: ["Press Retry.", "\"Details\" (if shown) names the rule the reply broke.", "If it keeps happening with the same rule, try another model and tell the developers which rule it was."] },
  ai_refused: { title: "The model declined", why: "The AI's safety filters refused to answer this message.", fix: ["Rephrase the message.", "Try a different model."] },
  ai_config: { title: "AI connection is misconfigured", why: "Something in the connection settings is missing or not allowed, such as the key, the endpoint, or a private-network address.", fix: [`${AI_SETTINGS} and correct the setting named in the message.`] },
};

export const KNOWN_ERROR_CODES = Object.keys(HELP);

export function explainError(code?: string | null): ErrorHelp {
  return (code && HELP[code]) || HELP.error;
}
