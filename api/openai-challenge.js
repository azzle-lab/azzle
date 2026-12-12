/**
 * OpenAI apps/plugin directory domain verification.
 * Served at /.well-known/openai-apps-challenge (see vercel.json rewrite).
 * The token comes from the OPENAI_APPS_CHALLENGE env var (shown in the OpenAI
 * submission portal); it is a public verification token, not a secret.
 * Returns only the exact token as plain text, or 404 when unset.
 */
export default function handler(req, res) {
  const token = String(process.env.OPENAI_APPS_CHALLENGE ?? "").trim();
  if (!token || (req.method !== "GET" && req.method !== "HEAD")) {
    res.writeHead(req.method === "GET" || req.method === "HEAD" ? 404 : 405, { "Content-Type": "text/plain; charset=utf-8" });
    res.end("");
    return;
  }
  res.writeHead(200, {
    "Content-Type": "text/plain; charset=utf-8",
    "Cache-Control": "no-store",
  });
  res.end(req.method === "HEAD" ? undefined : token);
}
