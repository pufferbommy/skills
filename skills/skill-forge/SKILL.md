---
name: skill-forge
description: >-
  Full-lifecycle engineering, auditing, prose polishing, and blind benchmarking for Agent Skills (SKILL.md, 1-level references/*.md, and optional check scripts) in local (.agents/skills/) or global (~/.agents/skills/) folders. Use when invoked ($skill-forge) or asked in Thai or English to build, upgrade, rewrite, shorten, audit stale paths or broken links, fix YAML frontmatter descriptions or cross-skill trigger routing, cut AI slop, or run Dev/Held-Out Trigger Evals and Blind A/B benchmarks on skills or reusable AI instruction guides (สร้างสกิลใหม่, ปั้นชุดคำแนะนำ AI, ปรับสกิล, ตัดคู่มือ AI ให้สั้น, เกลาภาษาสกิล, ตรวจลิงก์/คำสั่งเก่าใน .agents/skills/, แก้คำอธิบาย/ทริกเกอร์ผิดอัน, เทสต์เทียบก่อนหลัง), review-first or end-to-end. Do not use for domain or production workflows, episode postmortems or rules.ts-vs-skill hardening ($retro), basic Codex SKILL.md schema Q&A (create-skill), or pure app, hook, lint, or script code edits.
---

# Skill Forge: 5-Stage Skill Engineering Pipeline

Use this workflow to build, upgrade, audit, or benchmark Agent Skills in a repository (`.agents/skills/`) or globally (`~/.agents/skills/`).

## Reference guides and bundled validator

Read only the file needed for the current stage:
- Triage matrix, 3 skill archetypes, Diataxis rules, and unslop checklist: [archetypes-and-prose.md](references/archetypes-and-prose.md)
- Structural lock rules, Dev plus Held-Out Trigger Eval protocol, True Blind A/B and Adversarial Task Eval rubrics, and Transcript Context-ROI audit: [eval-and-lock.md](references/eval-and-lock.md)
- Deterministic validator, static unslop linter, sibling collision scanner, and blind router exporter:
  ```bash
  python3 ~/.agents/skills/skill-forge/scripts/check_skill.py --all <skills-dir>
  python3 ~/.agents/skills/skill-forge/scripts/check_skill.py --all --router-block <skills-dir>
  ```

## Scope and safety guards

- Modify only skill files and, when explicitly requested, skill validators. Never advance production workflows, auto-approve Human Gates, or edit unrelated application code.
- Before editing any existing skill, copy the original folder to a scratch path outside the skill directory (such as `<artifactDir>/scratch/skills-snapshot-before/` or `/tmp/`) so before-and-after evals compare against the true baseline.
- If the user asks for a review or plan first, return the defect table and 5-stage plan without editing files. If the user asks to build or upgrade now, run all 5 stages through verification.

## Stage 0: Triage and subtraction

Before drafting any prose, decide whether the requirement belongs in a skill at all (full matrix in [archetypes-and-prose.md](references/archetypes-and-prose.md)):
1. Deterministic rule violated twice or more belongs in code, schema, lint, or a hook, not prose.
2. Always-on repository law under 40 lines belongs in `AGENTS.md` or a rule file.
3. Repeatable mechanical checks or transforms belong in a zero-dependency script under `scripts/` (when the repository allows bundled scripts) or a repository CLI.
4. Multi-step domain workflows, judgment calls, failure recovery, and taste belong in a skill.
5. On upgrades, delete obsolete, duplicated, or generic lines first. Apply the Uniqueness Cut Test: if a sentence could sit unchanged inside another project's skill, delete it.

## Stage 1: Sharpen from raw sources

Answer four questions from live code, schemas, CLIs, hooks, and real artifacts in the target repository. Never copy vague summaries:
1. **Top-pro move:** What would a domain expert inspect, verify, or prevent that the prompt or old skill forgot?
2. **Rawest source:** Which live commands, schemas, configs, or disk artifacts hold the source of truth?
3. **Concrete methods and tools:** Which exact CLI commands, flags, scripts, and subagents execute the work? Remove invented flags and redundant commands.
4. **External proof:** Which objective checks prove correctness without relying on AI judgment?

Run `scripts/check_skill.py` on the target skill directory now to discover repository validators and measure baseline lines, token cost, and warnings. Complete this raw-source check in review-first mode too: verify every file path, tech stack claim, and CLI flag mentioned by the target skill against live repository files before writing the defect table. If a taste tradeoff cannot be settled by inspecting the repository or running an experiment, ask the user briefly before locking it.

## Stage 2: Architect and run dual evals

### 2.1 Pick the archetype and file layout
Match structure and freedom to the skill archetype in [archetypes-and-prose.md](references/archetypes-and-prose.md) (Pipeline, Diagnostic, or Craft):
- Keep `SKILL.md` under 220 lines (aim for 70 to 130 lines) containing only the How-to steps, short *why* rules, Output Contracts, and reference links.
- Move lookup tables, schemas, failure-recovery matrices, micro-artifacts, and `❌` vs `✅` calibration into flat 1-level `references/*.md` files. Skip `references/` if the whole skill fits in ~100 lines.
- Respect repository layout locks. Never store evals, snapshots, nested directories, or temporary files inside a skill folder.

### 2.2 Write frontmatter and `description`
- Match `name` exactly to the folder name. Avoid `disable-model-invocation: true` on Antigravity and T3 Code because it hides the skill from `<skills>` and `$name`.
- Place `description: >-` as the last YAML key, between 81 and 1024 characters, with zero `<` or `>` characters and zero em dashes.
- Write in third person covering WHAT the skill does, WHEN to use it (both review-first and end-to-end), natural user phrases in the target languages, and a negative near-miss guard excluding sibling skills, bare ambiguous prompts, and pure code edits.

### 2.3 Run the dual eval loop
Use independent read-only subagents when CLI eval runners are unavailable. Follow [eval-and-lock.md](references/eval-and-lock.md):
1. **Dev plus Held-Out Cross-Skill Trigger Eval (20 queries):** Export all sibling frontmatters with `check_skill.py --all --router-block`. Tune `description` on the 12-query Dev set until it reaches `12/12`, then evaluate once on the 8-query Held-Out Unseen Paraphrase set (zero shared jargon tokens from `description`). Target `20/20` with zero cross-skill collisions.
2. **True Blind A/B plus Adversarial Task Evals (1 to 3 tasks):** Run parallel subagents on identical tasks using the BEFORE snapshot versus the upgraded draft, including at least 1 adversarial trap (missing file, unapproved gate, confounded metric, or invalid flag). Randomize outputs as `Output X` and `Output Y` for a blind comparator, and audit subagent transcripts to cut wasted tool calls and repeated helper work.

## Stage 3: Polish prose (Diataxis and unslop)

Check every edited markdown file against [archetypes-and-prose.md](references/archetypes-and-prose.md):
1. Separate Diataxis modes: `SKILL.md` stays How-to; each `references/*.md` splits Part A (dry Reference facts) from Part B (Explanation and calibration).
2. Keep one idea per sentence, place every warning or condition before the step it guards, and name real files, flags, rule IDs, and commands.
3. Cut AI vocabulary, abstract metaphor nouns, em dashes, decorative emojis, slash chains, and chatbot filler.
4. Keep every count, path, and command true at the moment you save.

## Stage 4: Deterministic structural lock

1. Run `python3 ~/.agents/skills/skill-forge/scripts/check_skill.py --strict --strict-unslop <skill-dir>` (and `--all` across the sibling directory) and resolve all errors and warnings.
2. If the repository defines its own validator (such as `bun run verify:arch`), run it directly uncached.
3. If you also edited code, hooks, or config, run the full repository check suite (such as `bun run check`).
4. Close with the Output Contract below.

## Output contract

```markdown
- **Files created or edited:** `<paths>`
- **Stage 0 (Triage):** <skill vs code/rule/script decision and major cuts>
- **Stage 1 (Sharpen):** <raw sources inspected and top-pro gaps closed>
- **Stage 2 (Evals):** Trigger Dev `<old>/12` to `<new>/12`, Held-Out `<n>/8` (`<total>/20`) | Blind A/B `<winner and key deltas>` | Adversarial `<pass/fail>` | Context-ROI `<lines and est tokens>`
- **Stage 3 (Prose):** <Diataxis splits and unslop fixes>
- **Stage 4 (Verify):** `check_skill.py` `<result>` | repo validator `<result>`
```
