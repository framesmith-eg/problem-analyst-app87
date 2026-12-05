# Problem Analyst for Designers — AI Backend V2

This version preserves the original Editor Tools (Timecode, Bitrate, Safe Zones) and connects the Problem Analyst form to a server-side OpenAI Responses API function.

## Deploy

1. Import this GitHub repository into Vercel. Keep the project root as `./`.
2. In Vercel → Project → Settings → Environment Variables, add `OPENAI_API_KEY` with the secret API key. Optionally add `OPENAI_MODEL` (default: `gpt-6.2-sol`).
3. Redeploy after adding the variables.
4. Open the Vercel deployment URL. The GitHub Pages URL remains a static demo; its AI form will explain that it needs the Vercel deployment.

## Security notes

- Never put `OPENAI_API_KEY` in HTML, JavaScript, GitHub, or chat messages. Store it only in Vercel Environment Variables.
- The API validates inputs, limits text length, caps output, and includes a small in-memory per-instance throttle. That throttle is temporary and is NOT a production-grade global rate limiter. Before public launch, add durable rate limiting, authentication, usage metering, monitoring, and abuse protection.
- Do not add payment or subscription claims until billing, webhooks, and entitlement checks are implemented.
- API usage may incur charges. A parent/guardian should supervise any account creation, payment method, and API billing.

## API

- `GET /api/analyze` returns service health and whether the key is configured (never returns the key).
- `POST /api/analyze` accepts `{ issue, issueLabel, app, device, details }` and returns `{ analysis, model }`.

## Local preview

The static UI can be opened directly, but the server function requires a compatible deployment/runtime.
