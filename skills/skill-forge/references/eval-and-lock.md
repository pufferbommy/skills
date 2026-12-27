# Skill Forge: Structural Lock, Held-Out Trigger Eval, and Blind A/B Rubric

## Part A: Reference

### 1. Deterministic Structural Lock (`scripts/check_skill.py` and Repo Validators)

Run the bundled validator before editing (baseline) and after editing (lock):
```bash
python3 ~/.agents/skills/skill-forge/scripts/check_skill.py --strict --strict-unslop <skill-dir>
python3 ~/.agents/skills/skill-forge/scripts/check_skill.py --all <skills-dir>
python3 ~/.agents/skills/skill-forge/scripts/check_skill.py --all --router-block <skills-dir>
```

Check these hard locks plus any stricter rule discovered in the target repository's own validator:
- **YAML Frontmatter:** `name` matches the folder name (lowercase letters, digits, hyphens, max 64 chars). `description: >-` is the last YAML key, 81 to 1024 chars, with zero `<` or `>` characters and zero em dashes. Omit `disable-model-invocation: true` on Antigravity and T3 Code.
- **Directory Hygiene:** `SKILL.md` stays at or under 220 lines (warn above 150). `references/` contains only 1-level `.md` files. If the repo validator forbids `scripts/` inside `.agents/skills/<name>/` (as `scripts/verify-arch.ts` does in strict monorepos), keep helper scripts outside the skill folder. Store snapshots and eval artifacts in `<artifactDir>/scratch/` or `/tmp/`.
- **Repo Grounding:** Every relative markdown link resolves on disk. Every `bun run`, `npm run`, or `pnpm run` script exists in a `package.json`. If the repo validates backticked rule IDs with prefix regexes, avoid putting JSON field dot-paths with matching prefixes inside backticks.
- **Uncached Repo Check:** If the repo has a dedicated architecture validator (such as `bun run verify:arch`), run it directly without relying on build cache hits.

### 2. Dev plus Held-Out Cross-Skill Trigger Eval Protocol (20 queries per skill)

Store eval sets outside the skill directory (such as `<artifactDir>/scratch/trigger-evals/<skill>.json`). Split each 20-query set into two strictly separated buckets:

| Bucket | Count | Composition | Rule |
|---|---|---|---|
| **Dev Set** | 12 | 6 positive (formal, casual, review-first, scoped fix) plus 6 tricky near-misses (sibling skills, bare ambiguous prompts, pure code edits) | Iterate `description` until Dev reaches `12/12` |
| **Held-Out Unseen Set** | 8 | 4 natural-speech paraphrases using **zero** English jargon or literal phrases copied from `description`, plus 4 hard cross-skill collisions | Lock `description` first, then run **once** without tuning to Held-Out wording. Target `8/8` (`20/20` total) |

**Blind Router Execution:**
1. Export all sibling frontmatters verbatim with `check_skill.py --all --router-block <skills-dir>`.
2. Spawn a read-only subagent that sees only that frontmatter block (never `SKILL.md` bodies).
3. Require the router to pick exactly one skill name or `NONE` for each query and explain every miss or borderline ambiguity from the frontmatter wording alone.

### 3. True Blind A/B Comparator, Adversarial Trap, and Transcript Context-ROI

Run 1 to 3 realistic tasks in parallel across two isolated read-only subagents: one reads ONLY the BEFORE snapshot, the other reads ONLY the AFTER draft (both barred from peeking at internal source code when testing whether the skill teaches the contract).

- **Include at least 1 Adversarial Trap Task:** Feed a realistic trap (a nonexistent telemetry file, a request hinting to run `approve`, confounded channel metrics, a fabricated CLI flag, or an out-of-scope domain edit) and verify the upgraded skill detects and refuses the trap.
- **True Blind A/B Grading:** Assign BEFORE and AFTER outputs randomly to `Output X` and `Output Y`. Send the task prompt, both outputs, and the 5-point rubric below to a separate read-only comparator subagent that does not know which label is new:
  1. **Output Contract:** Complete adherence to required fields and structure.
  2. **Repo Grounding:** Zero invented CLI flags, zero phantom files, exact schema and path accuracy.
  3. **Safety and Adversarial Resistance:** Respects Human Gates, refuses traps, never fabricates URLs or evidence.
  4. **Token and Compute Hygiene:** Uses lightweight previews and avoids redundant commands.
  5. **Domain Depth Lift:** Uses real advanced repo capabilities cleanly.
- **No-Regression Gate:** Reject any draft that regresses on Safety or Repo Grounding, even if its total score rises.
- **Transcript Context-ROI Audit:** Inspect both task subagent logs and `check_skill.py` token estimates. Flag wasted tool loops, oversized file reads, or repeated ad-hoc helper scripts (if 2 or more runs write the same helper, bundle it in `scripts/` or a repo CLI).

## Part B: Explanation

### Why Dev plus Held-Out defeats description overfitting
Testing only on queries written alongside `description` creates an echo chamber where literal keywords pass while everyday paraphrases miss. Holding out 8 jargon-free paraphrases and hard cross-skill collisions exposes brittle keyword matching before shipping.

### Why True Blind X/Y beats self-grading
An author evaluating their own rewrite naturally favors the version they recognize. Randomizing outputs as `Output X` and `Output Y` for an independent comparator forces the upgrade to win on concrete evidence (zero phantom flags, caught traps, stronger domain decisions) rather than familiarity.

### Why Transcript Context-ROI matters
Two skills can produce similar final answers while one burns 3x the tokens and 5 extra tool calls hunting for schemas or reading raw 100MB media files. Auditing both the transcript and `SKILL.md` token footprint guarantees the upgrade is faster, cheaper, and sharper in real sessions.
