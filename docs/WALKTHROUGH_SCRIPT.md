# Complete 10-Minute Word-for-Word Walkthrough Script (Loom)

**Style:** Conversational, natural — like talking to your future manager on Zoom.  
**Format:** Screen-share (`http://127.0.0.1:3000`) + small Loom webcam bubble.  
**Pacing:** ~1,300 spoken words ≈ **9.5–10.5 minutes** at a calm, comfortable speaking pace.  
**Setup before clicking Record:**
1. Open `http://127.0.0.1:3000` in Chrome (full width, zoom `90%` or `100%` so everything fits cleanly).
2. Make sure the **top-right dropdown** is set to `Latest / Live Run` and you are on **Tab `1. Run Agent`**.
3. Keep this script open on your phone or second screen. **Don’t memorize it — just read naturally and pause between clicks.**

> **[ACTION]** = what to click/show on screen.  
> **Plain text** = what to say out loud.  
> *Tailored directly to FlytBase’s BDR Outbound JD (“build the machine that finds them”, “AI as leverage”, “systems builder”, “hacker creativity”, outcomes over activity).*

---

## 0:00–1:15 · Intro, Brief & Why I Built a Machine (Not Templates)

**[ACTION: Show `Tab 1. Run Agent`. Smile at your webcam bubble, cursor resting near the top bar.]**

"Hey team — I’m Vadic Jaiswal, and this is my walkthrough of **FlytScout**, the autonomous outbound research and email machine I built for the FlytBase BDR Outbound assignment.

You wrote in the role description: *‘Don’t wait for leads — build the machine that finds them’*, and *‘you don’t run one-off campaigns, you build replicable, compounding outbound machines.’* That’s exactly how I approached this — not blasting 500 generic templates, and not just talking about AI theoretically, but actually shipping something that works end-to-end.

I’ll be completely upfront about my background too: I’m a **business student focused on marketing and operations** — and I love building real systems by using AI as leverage. So I built, debugged, and hardened this whole workflow with AI so I could spend my brainpower on the **hunter instincts**: picking the right $5B+ accounts, keeping customers and JV partners out, forcing every fact to be verified, and writing emails that a Site Director at a mining company would actually reply to.

Quick brief reminder: **large-scale lithium, copper, and iron ore mining in Latin America**, modelled on **SQM**, targeting **Head of Operations, VP of HSE, and Site Directors**. Everything runs locally right here — **Tavily, Gemini, Groq, and Hunter** are live in the top bar, **Apollo** is intentionally off because Apollo gates its API behind a paid plan, and zero API keys are exposed in the UI or pushed to GitHub — they live strictly in a gitignored `.env` file."

---

## 1:15–2:30 · Setup + Quick 30-Second Live Run Demo

**[ACTION: Quickly gesture over Card A (Target Market), Card B (Proof Points), and Card C (Run Settings). Set `Target Accounts` to `1`, click `English`, turn off A/B just for the quick live demo, then click `▶ Run Outbound Agent`. It jumps to `Tab 2. Live Trace & ICP`.]**

"Before I walk through a full finished run, let me show you what the setup looks like. Card A is the target market — notice there’s nothing hardcoded in the code. You can swap out mining for rail yards or ports, and the agent rebuilds its whole search strategy around whatever reference account you give it.

One important detail here: under **existing customers and JVs to exclude**, I didn’t just exclude SQM, Anglo American, and NovaAndino. **My first run actually pulled Codelco as a prospect.** I caught that Codelco is SQM’s joint-venture partner in **NovaAndino Litio** from late 2025, so I added Codelco to the exclusion list — you never want to cold-email a customer’s JV partner.

Card B holds FlytBase’s verified customer proof stack — **SQM, Anglo American, Shell, and CSX**. And Card C lets you switch languages between English, Spanish, or both, toggle A/B variants, and even upload an Apollo or SignalHire CSV export for zero credits.

Let me kick off a live 1-account run right now so you can see the pipeline actually firing — it’s going out to Tavily right now, pulling real public pages on SQM, and building the ICP dynamically."

**[ACTION: Let the log stream for ~20–30 seconds, then click `Stop Run`. Next, open the top-right Run History dropdown and select `2026-12-29T14-52-42 · Sociedad Química y Minera (3 accts)`.]**

"Cool — you can see it pulling live web hits and logging every step in real time. Because free-tier LLM APIs are rate-limiting today — Gemini is throwing occasional 503s and Groq’s free tier caps at 8,000 tokens per minute — a full 3-account bilingual A/B run takes around 14 minutes. So instead of us sitting here watching a loading bar, I’m going to click Stop and switch right to the **completed 3-account run** I just generated."

---

## 2:30–3:45 · How Target Accounts Match the ICP (`Tab 3. Accounts`)

**[ACTION: Click `Tab 3. Accounts`. Slowly move your cursor across the 3 rows and their score bars.]**

"Here’s what the system picked for our 3 target accounts — and look how balanced this is:
- **Southern Copper Corporation** in Peru — **Copper**, scored **90 out of 100**.
- **Rio Tinto** in Argentina — **Lithium**, scored **89 out of 100**.
- **Vale S.A.** in Brazil — **Iron ore**, scored **86 out of 100**.

Every single commodity from the brief — copper, lithium, and iron ore — is covered, every company is a real massive operator, and SQM, Anglo American, NovaAndino, and Codelco were all kept out.

Every score breaks down transparently across five buckets: **Scale (25), Vertical Fit (25), Geography (20), Hazard/24x7 (15), and Tech/Expansion (15)** — and every single account has a clickable source URL, not a made-up justification."

---

## 3:45–5:00 · Research, Triggers & Contact Waterfall (`Tab 4. Research` → `Tab 5. Contacts`)

**[ACTION: Click `Tab 4. Research`. Scroll briefly over Southern Copper, Rio Tinto, and Vale.]**

"In **Research**, the agent checks expansions, safety events, drone/automation initiatives, and contractor evidence — and every single bullet has to match an exact URL it actually retrieved. Notice here on **Southern Copper**, it explicitly says *‘No explicit contractor usage found — ask rather than assume.’* I put that guardrail in because bad outbound tools assume every mine uses contractors and get called out immediately.

And it pulls real, strong buying triggers: Southern Copper’s **$20.5 billion expansion** and **OEFA Cuajone review**, Rio Tinto’s **$4.8 billion lithium/copper push** plus the SimFer safety incident, and Vale’s **Serra Sul +20 million ton expansion**."

**[ACTION: Click `Tab 5. Contacts`. Point to the mix of roles, email statuses, and the `domain_mismatch` warning.]**

"Now in **Contacts**, this is where a bit of **resourceful hacker mindset** came in. Apollo blocks API search and enrichment on free plans, and SignalHire’s free API uses webhooks that don’t play nicely on localhost. Instead of getting stuck, I built a **4-tier waterfall**:
1. First, any uploaded Apollo or SignalHire CSV — zero credits, safe on Windows exports.
2. Second, Apollo API — intentionally off here since Apollo requires a paid plan for API access.
3. Third, public web search across LinkedIn, press releases, and leadership pages — checking that **both first and last name** appear in the snippet.
4. Fourth, **Hunter.io’s free API** (50 credits/month) to look up real work emails.

Across our 3 accounts, it found **7 real executives** — a really healthy mix: **2 Site Directors, 1 Operations Director, and 4 HSE Leaders**. *(One honest check I’d always do before sending: confirm on LinkedIn that senior Rio Tinto contacts like Eric Turner and Oupa Moagi actually own the **Argentina lithium** operations rather than a global-only remit.)*

And here are two real sales decisions I built straight into this stage:
- **Never guess emails (`not_found` over bounces):** Only 1 email came back fully verified on-domain (`paul.mcintyre@vale.com`), 3 are `found_unverified`, and **Manuel** and **Oupa** are honestly marked `not_found`. Most tools quietly guess `first.last@company.com` — which causes bounces that hurt domain reputation and violates data hygiene. Automation gets me 80% of the way; **I close the last 20% manually** — for Manuel, that means a Day-2 LinkedIn DM, checking Apollo’s free web UI for his direct, or calling the Peru site office.
- **High confidence ≠ right company (`domain_mismatch`):** Hunter gave me a **99%-confident** email for **Rodrigo Silveira** at Vale — except it ended in `@vli-logistica.com`, not `@vale.com`. A 99% score only proves the inbox exists, not that he’s still at the target company. So I added a check that flags any domain mismatch instead of sending blindly."

---

## 5:00–6:15 · Live Tour of 3+ Real Emails (`Tab 6. Emails`)

**[ACTION: Click `Tab 6. Emails`. Slowly scroll past all 3 accounts — Manuel (Southern Copper), Francisco (Rio Tinto), and Paul or Carlos (Vale).]**

"Here’s the output I’m most proud of — **26 personalized outreach packages** across all 3 accounts, formatted like real emails a busy executive can actually read on their phone: greeting, signal hook, value plus customer proof, one short question, and a clean sign-off.

You’ve got:
- **Manuel Ernesto Mendoza Ravello** — Site Director at **Southern Copper**
- **Francisco Pardo Venegas** — Site Director at **Rio Tinto**
- **Paul McIntyre** and **Carlos Medeiros** — HSE leaders at **Vale S.A.**"

**[ACTION: Click `Spanish (ES)` once, then `Variant B (Safety / Risk)`, then click back to `English (EN)` + `Variant A (Signal / Ops)`. Point at LinkedIn Note + Touch 2 box.]**

"Every contact gets **English and Spanish**, **Variant A** leading with operational signal and efficiency, and **Variant B** leading with safety and risk exposure — plus a **Day-2 LinkedIn connection note** capped under 280 characters with zero URLs, and a **Day-5 Touch 2 follow-up** using a *different* customer proof point. You’ll also notice proof-point variety across the run — **Anglo American, SQM, and CSX** are all used depending on context."

---

## 6:15–7:45 · Deep Walkthrough of One Email (`Manuel — Southern Copper EN-A`)

**[ACTION: Stay on `English (EN)` / `Variant A` for `Manuel Ernesto Mendoza Ravello — Southern Copper`. Click `Verify URL ↗` so the real Yahoo Finance article opens in a new tab, wait 2–3 seconds, then switch back to the dashboard and expand `Inspect Critic Trace`.]**

"Let’s zoom into one email — **Manuel Ernesto Mendoza Ravello**, *Gerente General de operaciones* at Southern Copper in Peru.

First, **what real signal did it use?** Let me click **Verify URL** right here — this opens the actual Yahoo Finance report about Peru’s environmental regulator **OEFA** reviewing tailings at Southern Copper’s **Cuajone** unit after heavy rains. That’s real, public, and specific.

Second, **why is this personalized to *him*?** Because he’s the Site Director running operations — not IT, not marketing. The hook connects regulatory visibility straight to scaling inspections during Southern Copper’s **$20.5 billion expansion**.

Third, **why this proof point and CTA?** It picked **Anglo American at Quellaveco** — which is literally *another copper mine in Peru* — for Touch 1, and **SQM’s 678 km² desert site** for Touch 2. And the call to action isn’t ‘let’s book an hour demo’ — it’s a low-friction **15-minute workflow comparison**.

Fourth, let me open **Inspect Critic Trace**. You can see the system didn’t just accept the first draft — it audited itself, pushed into **Round 2**, and selected the better draft at **8 out of 10 PASS**."

---

## 7:45–8:45 · One Design Decision I’m Proud Of

**[ACTION: Keep the Critic Trace visible briefly, or gesture cleanly toward `Tab 6. Emails`.]**

"If I had to pick **one design decision I’m genuinely proud of**, it’s **building hard verification guardrails and fault isolation around the AI instead of trusting whatever the model writes.**

Every single URL is checked against what Tavily actually returned. Deterministic code blocks placeholders, banned AI clichés, Spanglish, raw links inside LinkedIn notes, missing paragraph breaks, and unsupported mining jargon like ‘TRIFR’ or ‘acid ponds’ unless it’s actually in the evidence. And when two real free-tier limits hit me during testing — **Gemini’s older `2.5-flash` model was retired and threw 404s/503s, and Groq’s free tier caps at 8,000 tokens per minute** — I added shorter snippets, model cooldowns, and isolated errors so one rate-limited email never wiped out an entire account."

---

## 8:45–9:45 · Real Limitations Hit & How I’d Fix Them (`Tab 7. Failures & Fixes`)

**[ACTION: Click `Tab 7. Failures & Fixes`. Scroll slowly down the real cards.]**

"Now let me be completely honest about where this hits walls — that’s literally why I built a dedicated **Failures & Fixes** tab.

Four real examples straight from *this* run:
1. **Competitor false positive on Southern Copper:** It flagged `skydio`, and when you click the URL it’s actually about *‘Southern Co’*, a US electric utility — not Southern Copper. Fix: add an exact company-entity check before raising a competitor flag.
2. **One English sentence leaked into Spanish:** On Francisco’s Spanish Variant B, one sentence from the source fact stayed in English — our Critic caught it and marked it `7/10 NEEDS REVIEW`. Fix: add a language-consistency check on rewrites.
3. **Brazil speaks Portuguese, not Spanish:** All three Vale contacts were automatically flagged for localization because ES generated Spanish copy. Fix: add a native `PT-BR` toggle.
4. **Apollo’s paid API gate + Hunter gaps:** Apollo blocks API search and match on free plans, and Hunter returned 2 `not_found` plus 1 `domain_mismatch`. With more time and budget, I’d plug in paid **Apollo, Clay, or FullEnrich** for verified emails and mobiles, push straight into **HubSpot + Instantly/Smartlead**, and schedule automated trigger monitoring for new executive hires and CapEx approvals."

---

## 9:45–10:30 · Close on Strategy Doc (`Tab 8. Campaign Strategy`)

**[ACTION: Click `Tab 8. Campaign Strategy`. Slowly scroll once from top to bottom.]**

"And to wrap up — since the role talks about writing the playbook yourself and measuring outcomes instead of activity, here’s the **1-page Campaign Strategy** built to pair directly with this machine:
- A **7-touch, 21-day multi-channel sequence** across Email, LinkedIn, and calls
- **48-hour trigger fast-tracking** so intent drives priority
- **Tier 1/2/3 scaling from 10 to 200 accounts** — quick math: **200 accounts × 3 contacts = 600 buyers; at a 6% reply rate that’s ~36 replies, ~12 positive, and 5–6 qualified meetings** — plus feeding real objections like *‘we already have a drone contractor’* or *‘BVLOS approvals take too long’* straight back to marketing and product
- Clear **2-week Green vs Red metrics** focused on replies and booked discovery calls, not just emails sent
- And our **Week-1 A/B test** pitting **Variant B (Safety & Risk Exposure)** against **Variant A (Efficiency & Cycle Time)** across 60 to 100 contacts, optimizing strictly on positive replies and pipeline created.

This is built to be replicable — swap the reference account and you can point the exact same machine at energy, rail, or ports in an afternoon. Everything is live on **GitHub** (`vadicjaiswal8-pixel/flytscout`) with zero secrets committed, alongside the exported run bundle and this 1-page strategy. Thanks for watching — I’d love to walk through any part of this live!"
