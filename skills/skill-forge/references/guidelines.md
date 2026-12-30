# Skill Forge: Triage, Anti-Bloat Budgets, and Unslop Reference

## Part A: Reference

### 1. Triage Matrix

| Requirement type | Right home | Why not a skill? |
|---|---|---|
| Deterministic rule violated 2+ times | Code, schema, lint, or hook | Enforcers never forget; prose wastes context |
| Always-on repo law (`<= 40` lines) | `AGENTS.md` | Always loaded without trigger misses |
| Repeatable check or transform | Repo CLI or `scripts/` | Zero tokens and deterministic output |
| Workflow, recovery, domain taste | `SKILL.md` (+ optional `references/*.md`) | Loaded only when triggered |

### 2. Anti-Bloat Budgets (checked by `scripts/check_skill.ts`)

- **Frontmatter `description`:** Target `81` to `500` chars (hard max `1024`). Remember every skill description is injected into `<skills>` on every turn.
- **`SKILL.md` size:** Target `<= 1,500` est tokens and `<= 120` lines (warn `> 1,600` tokens or `> 120` lines; hard cap `2,500` tokens / `220` lines).
- **Line density:** Warn if average non-empty body line exceeds `240` chars (prevents wall-of-text compression tricks).
- **`references/*.md`:** Optional flat 1-level `.md` files only; warn when combined reference tokens exceed `5,000`. Respect repo locks that forbid `scripts/` inside `.agents/skills/<name>/`.
- **Language efficiency:** Default to English prose for rules, steps, and engine specs, keeping native-language text inline only for trigger keywords, literal examples, calibration pairs, banned words, and tone anchors.

### 3. Unslop Rules (checked by `scripts/check_skill.ts`)

- **Uniqueness Cut Test:** Delete any sentence that could sit unchanged inside another project's skill.
- **No duplication:** Never mirror CLI `--help`/`--describe`, Zod schemas, or rule-ID catalogs inside markdown.
- **Banned slop patterns:** AI filler words (`crucial`, `delve`, `enhance`, `foster`, `landscape`, `pivotal`, `showcase`, `leverage`, `utilize`), abstract buzzwords (`substrate`, `paradigm`, `flywheel`, `north star`, `scaffolding`), chatbot closers, em dashes, decorative emojis, and arrows (`->`) in prose.

### 4. Optional Trigger Routing Check (only when routing changed or requested)

Export sibling frontmatters with `bun ~/.agents/skills/skill-forge/scripts/check_skill.ts --all --router-block <skills-dir>` and check 6 to 10 realistic prompts (positive paraphrases + near-miss sibling/bare prompts) against the descriptions alone to confirm zero collisions.

## Part B: Explanation

Every token in `<skills>` descriptions and loaded `SKILL.md` files competes with actual code and task context. Over-specifying micro-formulas, redundant CLI flags, or mandatory multi-subagent review loops turns a helpful guide into a cage that increases cost and makes frontier models produce formulaic output. Keep deterministic checks in code, keep `SKILL.md` short and crisp, and reserve prose for real domain judgment.
