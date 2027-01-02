# Ailem 9.0.0 source layout

The published compatibility entry point remains `../Ailem_8_3.html`. The ordered source components are the maintainable source of truth for the generated single-file build. They share the existing global application scope intentionally; they are not isolated ES modules yet. This keeps current Android, iOS and Windows loaders and existing IndexedDB records compatible.

- 01: data, family models, encrypted vault and enrollment helpers
- 02: device security, account lifecycle and common UI
- 03: Assistant, web search and website tools; local AI trained model and inference
- 04: family dashboard, utilities, games and messaging
- 05: legacy networking, backups and additional panels
- 06: relay synchronization and new-device enrollment
- 07: calls, permission checks and device capability detection
- 08: web/device update mechanism
- 09: UI animation effects and application startup
- style.css: interface and responsive rules
- shell.html / bootstrap.js: application document and startup
- build.py: deterministic assembly and executable-script CSP hashes

Build from the repository root with `python3 ailem-src/build.py`. Check the exact published file with `python3 ailem-src/build.py --check`. Run `node ailem-src/security-test.cjs` for new security and compatibility tests.

8.7 uses the current encrypted vault format, relay protocol, account identifiers and native package versions. Device security preferences live in the existing encrypted configuration, never in messages or server synchronization. The optional re-lock is an unattended-session protection, not per-account encryption or a change to the shared family password. The cooldown is local app friction, not server or offline brute-force protection. Device feature detection is not a physical hardware test.

## 8.8 data-integrity update

- A single AES-GCM/base64 ciphertext size boundary is enforced before encryption and before opening the write transaction. The previous vault stays intact if a new record would exceed the reader's limit.
- Downloaded records and cursor/quarantine metadata are persisted together in the serialized encrypted write queue. Only validated records can change messages. Confirmed malformed/authentication-failed payloads are quarantined (100 detailed entries per account/device; overflow count and sequence range in 8.8.1); transient transport failures are retried without skipping the cursor. Outgoing uploads are attempted independently. Connection > relay panel allows replay from the first quarantined packet; no server records are deleted.
- Account and cryptographic key formats, server API, and native packages remain unchanged. This does not provide per-member cryptographic isolation, shared-password rotation, per-user quota, or device revocation.
- Run `node server/integration-test.mjs` (Node 22.13+ with node:sqlite) against the current ordered source files and the unmodified 8.3 Worker/schema under an isolated in-memory database. This is not deployment or a real-device hardware test.

## 8.8.1 quarantine resilience

- Keep at most 100 detailed invalid-packet records plus a bounded overflow count and earliest/latest sequence positions. Overflow is not an error and does not stop downloads. The count and cursor are written atomically alongside the data.
- The Connection panel can rewind from the earliest quarantined sequence, including overflow. A durable replay marker keeps incomplete revalidation visible; the count is rebuilt from the server mailbox without doubling historical failures. No stored packets are removed, and replay depends on the original server records still being present.
- Explicit immutable-part-not-found and successful responses with invalid, empty or oversized chunk contents need three matching confirmations for the same packet/part. Generic HTTP errors, connection failures and unexpected response shapes never count as confirmed corruption. A good response or transport failure clears the corresponding confirmation. Cryptographic verification of complete payloads remains unchanged.
- Regression coverage includes 101 and 1,000 invalid packets, healthy messages after them, failed overflow and replay writes, resuming a replay from persisted state, repairing an overflow entry, repeated replay counts, malformed stored chunks and transient network responses. The Worker and schema are unmodified.

## 8.9.0 Worker security update

The web build is backward compatible with the 8.3 Worker. It displays actual server security capabilities in Connection, and respects rate-limit or storage-quota retry windows independently for uploads/downloads. Deploy the separate `server/worker-8-9.mjs` to Cloudflare for server-side protection; see `server/README-8-9.md` for configuration, migration, rollback and reproducible test steps. The source update alone does not activate live quotas.

## 8.9.2 application maintenance

- Web update checks expire after 12 seconds, bound received manifest data, ignore superseded/closed panels, and expose check/retry status. Existing exact release URL allowlist and native package versions are unchanged.
- Connection panel shows the last completed sync in the current session and offers a rate-limited manual sync that respects pending server retry windows and active sync work. No new server calls while offline.
- Web header/title are derived from the web version constant.
- Run `node ailem-src/maintenance-test.cjs` for update and sync regression coverage.

## 8.9.3 performance maintenance

- Chat renders at most 80 visible bubbles per page; older and newer pages expose every message, and local search jumps to the matching page (or linked reaction parent). The underlying history and read semantics are unchanged. The album mounts at most 24 records; video is fetched/decoded when played rather than preloading metadata.
- Idle polls no longer rebuild unchanged panels. Receipt-only changes avoid rebuilding the chat; receipt lookups stop after locating the displayed nodes. Unread counts and receipt reconciliation use per-room sets. Local search normalizes each matching candidate only once, debounces input, and retains at most 100 results.
- Outgoing immutable records with all recipient markers already acknowledged skip expensive media validation. Up to eight acknowledged uploads share a single encrypted vault write. Partial network failure still persists acknowledged records; failed persistence restores marker state so deterministic uploads can retry. No change to crypto parameters, packet IDs, SQLite, or D1 schema.
- Base64 decoding retains atob and its existing validation while replacing per-byte callback allocation with a loop. Encoding uses native toBase64 where available and the prior fallback otherwise.
- `node ailem-src/performance-test.cjs` validates synthetic large histories and upload batching, and prints an observational Base64 comparison. `node ailem-src/browser-performance-test.cjs [previous-html]` runs a real Chromium test with an externally installed Playwright package and Chromium, using synthetic data only. No timing threshold or real-device performance claim.

## 8.9.4 Ailem AI 1.0

- Original on-device Turkish intent classifier: deterministic multinomial naive Bayes trained on 213 synthetic phrases across 14 intents. Not a general-purpose generative language model. Training uses no actual messages or private family data; there is no online learning or remote request from the local inference path.
- Five styles, selected by the already active account. Aslıhan receives larger text and controls, Ömer light humor, Yusuf Alp an explicitly opted-in session-only joking mode for direct self-roast requests. Other accounts cannot enable that mode. Alican and Ceyda receive concise and warm/practical styles respectively.
- Read-only family lists are rendered locally. Writes use strict supported commands and existing field validation, frozen proposals, account-bound explicit consent, and the existing encrypted save/sync pipeline. No automatic actions, destructive operations, or command execution.
- Gemini is preserved as a separately selected online engine; no automatic forwarding of unsupported prompts. Switching engines clears the conversation and joking mode. No Worker, encrypted vault format or native installer changes.
- Reproduce model: `python3 ailem-src/train-local-ai.py` (or `--check`). Run `node ailem-src/local-ai-test.cjs` for inference, privacy and consent regression tests.

## 8.9.5 Ailem AI 1.1 — natural-language dialogue
- 345 synthetic Turkish phrases, 22 intent classes and a finite curated knowledge bank. The original learned naive Bayes classifier is combined with bounded extraction of titles, dates, times and assignees, and explicit multi-turn clarification.
- Conversation-only state holds an incomplete request, previous educational topic, last arithmetic result and quiz question. Clearing the chat, switching model or account, or leaving the assistant clears the state. No private training or persistent AI conversation memory.
- Additional skills: bounded arithmetic parser without eval; percentages, unit conversion, device date/time, 28 small educational explanations with follow-ups, 25-entry English/Turkish dictionary and 10-question quiz. Unsupported questions receive an honest limitation; there is no remote fallback.
- No automatic records. Reuses existing validation and confirmation. Local AI needs no network once the app is loaded; opening the web page offline depends on caching and family sync still needs networking.

## 8.9.6 Ailem AI 1.2 — opt-in Gemini assistance
- Default local AI remains offline. Explicitly select “Ailem AI + Gemini · Akıllı destek” and accept the per-chat network disclosure. Local recognized requests stay local; unknown eligible questions may use the existing configured Gemini Worker. Use “Gemini’ye sor: …” in hybrid mode to explicitly request online help.
- The hybrid prompt includes the typed question, generic style (no account name), and only the preceding online question/answer when the user asks a follow-up. It never attaches local messages, panel records, device configuration or vault data. Obvious private-data/credential and family mutation requests remain local; users should not type secrets. The mode and online history are cleared when leaving/switching/clearing chat.
- Hybrid is answer-only, not an agent: a remote action response is rejected. Existing local read/write validation and consent remain intact, and the separate Gemini mode is unchanged. Worker failures and offline mode show local fallback; no automatic retries.
- Tests mock the existing Worker instead of sending real questions, use synthetic account data, test permission choice, local routing, online follow-up, rejection of remote actions and offline fallback. Live service availability and quotas depend on the existing Cloudflare configuration.

## 9.0.0 — Ailem AI 2.0 experimental local neural language model
- Separate explicit “Ailem AI 2.0 · Yerel dil modeli” mode uses the actual official pinned WebLLM 0.2.89 runtime in a dedicated worker and quantized Qwen2.5 1.5B or 7B Instruct open-weight model (Apache-2.0 original model cards). It is not a from-scratch Ailem-trained LLM. Personal styles are system prompts, not fine-tuned weights. Model weights are **not** shipped in the repository or downloaded automatically.
- Fixed model revisions and fixed WASM repository commit; generated runtime and WASM are same-origin files. The worker permits only the chosen model's pinned asset GETs during explicit first installation; probing, cache-only launch and generating text forbid network fetch. A browser whose model cache was evicted must reinstall. This does not guarantee a cold offline launch of the web app itself.
- First-time download estimated 880 MB / 4.3 GB, device graphics memory estimates ~1.9 GB / ~5.9 GB, actual requirements vary. WebGPU availability check, model cache and quota check, selectable light/strong model, install confirmation, progress, cache-only launch, stop/worker termination and targeted cache removal are provided. No external AI API or cloud GPU is used at inference.
- Context is at most three previous user/assistant pairs and strictly bounded; only typed messages and style prompt enter the model, no vault data, private chat history, or tools. Generated text is displayed via textContent only. Family records still use existing deterministic commands and explicit confirmation. Account switch, lock, or navigation destroys the model worker and chat memory.
- Existing small AI, hybrid and Gemini remain available; no Worker/database/vault or native installer changes. Model capabilities and Turkish quality depend on the chosen pretrained model; actual GPU inference must be verified on target hardware.
- Runtime directory: `ailem-llm`. Pinned npm package plus lockfile, WebLLM API contract, pinned WASM, build manifest and source build; generated runtime is produced on validation branch by the staged build workflow. Unit and Chromium tests mock the worker; they do not claim real GPU execution.
- Reproduce: `cd ailem-llm && npm ci --ignore-scripts && npm run check && npm run build` (pinned WASM assets must be present). See `models.json` for source IDs.
