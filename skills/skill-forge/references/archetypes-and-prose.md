# Skill Forge: Triage, Archetypes, Diataxis, and Unslop Reference

## Part A: Reference

### 1. Stage 0 Triage Matrix (Where should the knowledge live?)

| Signal in the requirement | Right home | Why not a skill? |
|---|---|---|
| Deterministic bug or rule violated 2 or more times | Code, schema, lint rule, or hook | Models still forget prose under long context; enforcers never forget |
| Short repo-wide law active on every turn (under 40 lines) | `AGENTS.md` or always-on rule | Always-on rules avoid trigger misses |
| Mechanical validation, parsing, or formatting repeated identically | Zero-dependency script in `scripts/` or repo CLI | Scripts cost zero tokens and have zero output variance |
| Multi-step workflow, decision tree, failure recovery, or domain taste | Agent Skill (`SKILL.md` plus optional `references/*.md`) | Progressive disclosure loads rich guidance only when needed |

### 2. Three Skill Archetypes and Degrees of Freedom

| Archetype | Freedom | Must-have ingredients | Avoid |
|---|---|---|---|
| **Pipeline** (deploys, releases, media production, migrations) | Low | Verified CLI step table, explicit Human Gates, Failure-Recovery Matrix (symptom, root cause, exact fix command), 1 real 6 to 12 line Micro-Artifact snippet | Invented flags, duplicate commands, vague recovery steps |
| **Diagnostic** (retro, postmortem, security or performance audit) | Medium | Verified Evidence Map (files that exist vs files that do not), Confounder or Bias Checklist, Decision table splitting Deterministic fixes from Taste tradeoffs | Hallucinated telemetry paths, raw unconfounded averages |
| **Craft** (writing, visual direction, code review taste) | High | Concise *why* principles, 3 to 5 real Bad vs Good calibration pairs from actual wins and failures, clear Output Contract | Rigid regex rules or walls of "NEVER" warnings |

### 3. Curated Technical-Writing and Unslop Rules

Apply these concrete rules to every skill file before running `check_skill.py --strict --strict-unslop`:
1. **Uniqueness Cut Test (`unslop #27`):** Delete any sentence that could appear unchanged in another project's skill. State the concrete file, command, mechanism, or number.
2. **Diataxis Separation:** Put procedures in `SKILL.md` (How-to). Inside each `references/*.md`, split **Part A: Reference** (dry tables, specs, exact flags) from **Part B: Explanation** (rationale, tradeoffs, calibration).
3. **Sentence Mechanics (STE and Global English):** Write one thought per sentence. Put the warning or condition before the command it guards. Use real symbol and file names instead of synonyms. Keep one name per concept everywhere.
4. **Banned Slop Patterns (auto-checked by `check_skill.py`):**
   - Banned AI words (`unslop #7, #31`): `additionally`, `crucial`, `delve`, `enhance`, `foster`, `landscape`, `pivotal`, `showcase`, `testament`, `underscore`, `vibrant`, `utilize`, `leverage`.
   - Banned abstract nouns (`unslop #26`): `substrate`, `wedge`, `vector`, `nexus`, `primitive`, `scaffolding`, `paradigm`, `ratchet`, `north star`, `flywheel`.
   - Banned filler (`unslop #8, #9, #20, #23`): `serves as`, `stands as`, `boasts`, `in order to`, `it is important to note`, `not just X, but Y`, chatbot closers.
   - Banned punctuation tells (`unslop #13, #18, #33`): em dashes, decorative emojis, arrow symbols in prose, and long slash chains. Use periods, commas, and plain conjunctions.

## Part B: Explanation and Calibration

### Why subtraction raises skill performance
Every sentence in `SKILL.md` competes for attention in the active context window. When a skill pads 180 lines with rules the model already obeys or prose duplicating a validator, middle instructions lose salience and token cost rises without lifting pass rate. Moving deterministic invariants to scripts or code lets the skill focus exclusively on judgment, edge cases, and exact repo truth.

### Calibration (Bad vs Good)

| Bad | Good |
|---|---|
| Writes 45 lines begging the model to count YAML characters and check broken markdown links by hand. | Bundles `scripts/check_skill.py` to verify frontmatter length, links, and slop terms in 20ms with zero variance. |
| Copies a generic reminder ("Write clean code and double-check your outputs") into every skill. | Deletes generic reminders under the Uniqueness Cut Test and cites the real command (`bun run verify:arch`) plus exact failure modes. |
| Mixes 20 lines of historical background, 13 DSP presets, and Gate 2 commands inside one `SKILL.md` paragraph. | Keeps Gate 2 commands in `SKILL.md` (How-to), puts the 13 DSP specs in `references/` Part A (Reference), and puts the acoustic rationale in Part B (Explanation). |
| Adds a 5-line warning to `SKILL.md` after the same CLI bug happens three times. | Routes the recurring bug to code or a lint enforcer during Stage 0 Triage, then removes the redundant prose warning. |
