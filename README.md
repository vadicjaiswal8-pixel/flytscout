# FlytScout — Autonomous Outbound Engine (FlytBase v2)

A zero-dependency, fully inspectable Node.js AI agent that turns any outbound campaign brief into **ICP-scored accounts, verified research briefs with buying triggers, enriched contacts, persona-aware EN/ES outreach sequences, and a transparent Failures & Fixes audit log** — with a live local web dashboard.

## Pipeline Architecture

```text
Campaign Brief (any vertical + reference account)
   │
   ├─► Stage 0: Dynamic ICP Builder        (models reference account, generates search queries)
   ├─► Stage 1: Account Discovery & Score  (100-pt rubric, customer/JV exclusions, buffer backfill)
   ├─► Stage 2: Deep Research & Triggers   (verified facts + snippets, trigger tags, drone competitor scan)
   ├─► Stage 3: Contact Waterfall          (CSV -> Apollo API -> Public Web/LI -> Hunter.io Email Finder)
   ├─► Stage 4: Persona Email + Critic QC  (EN/ES toggle, A/B variants, Touch 1 + LI + Touch 2, best-draft loop)
   └─► Exporter + Dashboard                (runs/<id>/ & output/: CSV, MD, JSON, Audit Trace, Failures & Fixes)
```

## Quick Start (Node.js 18+, zero `npm install`)

```bash
cp .env.example .env
# Add your rotated API keys to .env (NEVER commit .env or keys.txt!)
npm start
# Open http://127.0.0.1:3000
```

Run automated unit tests (CSV BOM/CRLF, company matcher, full-name verification, URL grounding, anti-slop checks, secret masking):

```bash
npm test
```

## Free-Tier API Setup

| Provider | Required? | Free Tier (no card) | What It Powers |
|---|---|---|---|
| **Tavily** | **Yes** | 1,000 searches/mo | Live web search for ICP, accounts, research, public contacts |
| **Gemini** | At least 1 LLM | Free AI Studio tier | Primary reasoning, extraction, drafting, critic QC |
| **Groq** | Optional fallback | Free tier | Automatic fallback if Gemini hits quota/errors |
| **Hunter.io** | Optional (free API!) | **50 credits/mo** | Synchronous email finder (`linkedin_handle` or `domain + name`) |
| **Apollo.io** | Optional (paid API) | Free web UI (75/mo) | Enrichment/search API requires paid plan; on free tier, use **Apollo CSV export** in the UI |
| **SignalHire** | CSV upload | 5–10 credits/mo | Free API uses async webhooks (not localhost-friendly), so import SignalHire CSV exports directly in the UI |

> **Security:** Never commit `.env` or `keys.txt` to GitHub or include them in a submission zip. `.gitignore` protects both by default, and `/api/config` exposes only boolean key flags.

## Key Engineering Guardrails
- **Dynamic brief execution:** Zero hardcoded minerals, countries, or years — swap the vertical/reference account live in a demo.
- **Canonical URL grounding:** Every company source, research fact, trigger, LinkedIn URL, and email `signal_url` must match a retrieved Tavily result.
- **No guessed emails + domain-mismatch check:** Contacts without verified API/CSV matches are flagged `not_found`, and Hunter results whose domain differs from the target account (e.g., affiliate spin-offs) are flagged `domain_mismatch`.
- **Safe CSV ingestion:** Strips UTF-8 BOM, handles CRLF/quoted fields, and uses distinctive-token company matching (so `"Minera Escondida"` never falsely matches `"Minera Los Pelambres"`).
- **Best-draft Critic loop & strict 5-block format:** Runs deterministic checks (greeting, paragraph spacing, sign-off, length, placeholders, banned AI phrases, Spanglish, raw URLs in LinkedIn notes, unsupported contractor/jargon claims, URL grounding) + a sceptical mining-buyer LLM audit, keeps the highest-scoring round, and saves the full Round 1 → Round 2 trace.
- **Fault-isolated multi-LLM fallback:** Per-model rate-limit cooldowns (Gemini + Groq), strict JSON fallback retries, and per-contact error isolation so transient API limits never discard saved accounts.
- **Transparent Failure Log:** Walls hit (missing contacts/emails, domain mismatches, PT-BR localization flags, competitor drone mentions, low-score emails, API errors) surface in the **Failures & Fixes** tab and `failures.md`.

## Included Deliverables
- **System Access:** This modular repo (`src/`, `public/`, `server.mjs`, `tests/`)
- **Live Run Output:** Generated automatically under `output/` and timestamped `runs/<runId>/` (`accounts.csv`, `contacts.csv`, `research.md`, `emails.md`, `failures.md`, `results.json`, `audit.json`)
- **Campaign Strategy (1 page):** [`docs/CAMPAIGN_STRATEGY.md`](docs/CAMPAIGN_STRATEGY.md) (also viewable in the dashboard's **Strategy Doc** tab)
- **Walkthrough Video Script (8–12 min):** [`docs/WALKTHROUGH_SCRIPT.md`](docs/WALKTHROUGH_SCRIPT.md)
