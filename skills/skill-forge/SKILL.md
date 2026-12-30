---
name: skill-forge
description: >-
  Lean engineering, auditing, and trimming for Agent Skills (SKILL.md, 1-level references/*.md) in local (.agents/skills/) or global (~/.agents/skills/) folders. Use when invoked ($skill-forge) or asked to build, shorten, audit, fix frontmatter routing, or cut bloat in skills (สร้างสกิล, ปรับสกิล, ตัดสกิลให้สั้น, เกลาภาษาสกิล). Do not use for episode workflows, pure app code edits, or hook/lint code alone.
---

# Skill Forge: Thin-Harness Skill Pipeline

Build and trim Agent Skills so frontier models get high-signal domain judgment without token bloat or rigid cages.

## Reference and validator

- Triage matrix, anti-bloat budgets, and unslop rules: [guidelines.md](references/guidelines.md)
- Deterministic validator (token budget, density, links, unslop, sibling overlaps):
  ```bash
  bun ~/.agents/skills/skill-forge/scripts/check_skill.ts --strict --strict-unslop <skill-dir>
  bun ~/.agents/skills/skill-forge/scripts/check_skill.ts --all <skills-dir>
  ```

## Core anti-bloat laws

- **Optimize tokens, not line count:** Keep `SKILL.md` under `~1,500` est tokens (`<= 120` lines) and `description` under `500` chars. Never jam 300-char paragraphs to game a line cap.
- **English-first prose, native anchors only:** Write skill rules, structure, and workflows in English (non-Latin prose costs 2 to 3x more tokens per idea). Keep native-language strings inline only for `description` routing triggers, Bad vs Good examples, banned tokens, and language-specific tone anchors.
- **Never duplicate live CLIs, schemas, or code rules:** If the repo has `--describe`, live `schema`, or `next_action`, link the discovery command once and delete copied flag lists, enum tables, and rule IDs.
- **Trust frontier models (delete old crutches):** Cut generic reminders, long negative ban-lists, micro-step micromanagement, and historical stat dumps. Keep only domain taste, Bad vs Good examples, Human Gates, and non-obvious engine limits code cannot enforce.
- **No mandatory multi-subagent ceremony:** Verify with `check_skill.ts` plus the repo's real validator. Run a trigger check only when changing crowded cross-skill routing or when explicitly asked.

## 3-Stage Workflow

1. **Stage 1: Triage and subtract.** Decide whether each requirement belongs in code/schema/hook (recurring deterministic bug), `AGENTS.md` (short always-on repo law `<= 40` lines), or a skill (workflow, taste, recovery). Inspect live repo files, CLIs, and schemas first, then run `check_skill.ts` for baseline tokens and warnings. Delete obsolete or duplicated prose before writing anything new.
2. **Stage 2: Write lean skill files.**
   - Frontmatter: `name` matches folder, `description: >-` last key (`81` to `500` chars target, hard max `1024`, zero `<`/`>` or em dashes), stating WHAT, WHEN (target languages), and near-miss exclusions. Avoid `disable-model-invocation: true` on Antigravity/T3 Code.
   - Layout: Fit small skills in one `SKILL.md` without `references/`. Add flat 1-level `references/*.md` only when domain calibration or engine limits justify progressive disclosure. Keep `SKILL.md` procedural (How-to) and each reference split into dry Reference facts plus concise Explanation/Calibration.
   - Prose: One idea per sentence, warning before the command it guards, concrete paths/commands, zero AI slop or filler.
3. **Stage 3: Verify.** Run `check_skill.ts --strict --strict-unslop <skill-dir>` (and `--all` if sibling skills exist) plus any repo validator (such as `bun run verify:arch` or `bun run check`). Fix all errors and warnings before reporting paths, token before/after, and verifier results.
