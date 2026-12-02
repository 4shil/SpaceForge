# AI provider configuration

## What is implemented

The assistant currently supports OpenAI-compatible Chat Completions through OpenAI, OpenRouter,
or a custom HTTPS endpoint. The configured model must support the requested feature: tool calling
for project tools, vision for reference images, or Responses image-generation tools for the existing
3D AI render. Native Gemini API orchestration is not implemented yet.

## Configure a self-hosted instance

1. Start the SvelteKit Node app and open **Settings → AI**.
2. Choose OpenAI, OpenRouter, or Custom OpenAI-compatible endpoint.
3. Enter a model identifier and API key, then save. Custom endpoints may omit the key when the
   gateway is configured for keyless access. Model discovery and a small connection test are
   available after the first save.
4. For a custom endpoint, set `SPACEFORGE_CUSTOM_AI_HOSTS` on the server to a comma-separated list
   of exact hostnames. Only HTTPS endpoints are accepted; redirects, user info, URL queries and
   fragments are rejected. Keep the allowlist administrator-controlled.

`.env.example` contains a placeholder hostname only. Never place a provider API key in `.env`,
`src/env.ts`, source code, browser storage, project metadata, screenshots or commits.

## Credential lifetime and security boundary

The settings form sends the key to a same-origin SvelteKit route. The server stores it in process
memory under a random 256-bit opaque session ID delivered in an HttpOnly, SameSite=Strict cookie.
The browser can read only connection metadata and a masked final-four display. Keys are not written
to localStorage, cookies, project files, exports, logs or error responses. Old OpenPlan3D browser
key entries are removed when the non-secret settings store loads.

This is a self-hosted, single-process arrangement: credentials are cleared when the server restarts,
and multiple application instances need sticky routing or a future shared secure session store.
There is no account system, database, durable credential vault or cross-device settings sync.
Deploy only behind trusted TLS and keep custom hostname allowlists private. Each browser session
has its own provider configuration. Requests are limited to 12 per minute and two concurrent calls
per session, with configurable request timeout/output/tool/iteration limits and an optional
per-request token budget.

Provider model IDs and endpoint behavior change over time. SpaceForge does not choose a model for
you or claim that every model supports tools, images, structured output or usage reporting. The
settings connection test confirms a small text request only; capability flags are labeled
model-dependent when they are not guaranteed. Usage is provider-reported when available and
otherwise labeled estimated. No price estimate is shown because provider pricing and model billing
can vary.

Reference images must be PNG, JPEG or WebP and no larger than 5 MiB each before re-encoding. The
browser limits attachments to two images, scales them to at most 1600 px on the longest edge, and
the server caps the complete request body at 2.5 MB and combined decoded image payload at 5 MiB.
Images are transmitted only when attached to a request. The UI discloses that they go to the configured
external provider. Image metadata is discarded by canvas re-encoding. Do not attach private material
unless you accept the provider's data handling terms.

## API routes

- `GET/PUT /api/ai/settings`: read masked settings, save, or remove the session configuration.
- `GET /api/ai/models`: list provider models.
- `POST /api/ai/test`: make a bounded text connectivity test.
- `POST /api/ai/chat`: stream assistant text, allowlisted read-tool events, requirements updates and
  usage over SSE.
- `POST /api/ai/render`: proxy the existing 3D AI render through server-held credentials.

Chat completions use the OpenAI-compatible HTTP shape. OpenAI, OpenRouter and custom models may
vary in tool calling, image input, `stream_options`, usage, and cancellation behavior. Provider
errors are sanitized; responses do not echo raw upstream bodies.
