#!/usr/bin/env python3
from __future__ import annotations

import argparse
import json
import re
import sys
from collections import defaultdict
from dataclasses import dataclass, field
from pathlib import Path

SLOP_VOCAB_RE = re.compile(
    r"\b("
    r"additionally|crucial|delve|enhance|foster|landscape|pivotal|showcase|"
    r"testament|underscore|vibrant|utilize|leverage|"
    r"substrate|wedge|vector|nexus|primitive|scaffolding|paradigm|ratchet|north star|flywheel|"
    r"serves as|stands as|boasts|in order to|it is important to note"
    r")\b",
    re.IGNORECASE,
)
CHATBOT_RE = re.compile(r"\b(i hope this helps|let me know if|feel free to)\b", re.IGNORECASE)
DECORATIVE_EMOJI_RE = re.compile(r"[\U0001F300-\U0001FAFF]")
LINK_RE = re.compile(r"\[[^\]]+\]\(([^)#]+)(?:#[^)]*)?\)")
SCRIPT_CMD_RE = re.compile(r"\b(?:bun|npm|pnpm)\s+run\s+([a-z0-9-]+(?::[a-z0-9-]+)?)(?!\*|:\*)\b")
NAME_RE = re.compile(r"^[a-z0-9][a-z0-9-]{0,63}$")
STOPWORDS = {
    "use", "when", "whenever", "asked", "user", "thai", "english", "skill", "skills",
    "workflow", "local", "global", "repo", "files", "file", "code", "edits", "edit",
    "pure", "only", "explicitly", "invoked", "including", "even", "without", "not",
    "do", "for", "and", "or", "the", "with", "from", "that", "this", "any", "all",
    "run", "check", "checks", "new", "make", "help", "helps", "using", "agent",
    "agents", "monorepo", "studio", "channel", "channels", "episode", "episodes",
    "json", "md", "src", "scripts", "packages", "hooks",
}


@dataclass
class Finding:
    severity: str
    code: str
    path: str
    message: str


@dataclass
class SkillReport:
    name: str
    path: str
    desc_len: int = 0
    skill_lines: int = 0
    skill_tokens_est: int = 0
    ref_files: list[str] = field(default_factory=list)
    ref_tokens_est: int = 0
    script_files: list[str] = field(default_factory=list)
    description: str = ""
    findings: list[Finding] = field(default_factory=list)


def strip_code_spans(markdown: str, line_offset: int = 0) -> list[tuple[int, str]]:
    in_fence = False
    out: list[tuple[int, str]] = []
    for idx, line in enumerate(markdown.splitlines(), start=1 + line_offset):
        stripped = line.strip()
        if stripped.startswith("```"):
            in_fence = not in_fence
            continue
        if in_fence:
            continue
        cleaned = re.sub(r"`[^`]*`", "", line)
        out.append((idx, cleaned))
    return out


def parse_frontmatter(text: str) -> tuple[dict[str, str], list[str], str, int]:
    match = re.match(r"^---\n([\s\S]*?)\n---\n?", text)
    if not match:
        return {}, [], text, 0
    raw = match.group(1)
    body = text[match.end() :]
    body_offset = text[: match.end()].count("\n")
    fields: dict[str, str] = {}
    key_order: list[str] = []
    lines = raw.splitlines()
    i = 0
    while i < len(lines):
        line = lines[i]
        m = re.match(r"^([A-Za-z0-9_-]+):\s*(.*)$", line)
        if not m:
            i += 1
            continue
        key, val = m.group(1), m.group(2).strip()
        key_order.append(key)
        if val in {">-", ">", "|-", "|"}:
            block: list[str] = []
            i += 1
            while i < len(lines) and (lines[i].startswith("  ") or lines[i].strip() == ""):
                block.append(lines[i].strip())
                i += 1
            fields[key] = re.sub(r"\s+", " ", " ".join(b for b in block if b)).strip()
            continue
        fields[key] = val.strip().strip('"').strip("'")
        i += 1
    return fields, key_order, body, body_offset


def find_repo_root(start: Path) -> Path | None:
    cur = start.resolve()
    for candidate in [cur, *cur.parents]:
        if (candidate / ".git").exists():
            return candidate
    return None


def collect_repo_pkg_scripts(repo_root: Path | None) -> set[str]:
    if not repo_root:
        return set()
    known: set[str] = set()
    candidates = [repo_root / "package.json"]
    for sub in ("packages", "channels", "apps"):
        parent = repo_root / sub
        if parent.is_dir():
            candidates.extend(parent.glob("*/package.json"))
    for pkg in candidates:
        if not pkg.is_file():
            continue
        try:
            data = json.loads(pkg.read_text(encoding="utf-8"))
        except json.JSONDecodeError:
            continue
        scripts = data.get("scripts", {})
        if isinstance(scripts, dict):
            known.update(str(k) for k in scripts.keys())
    return known


def detect_repo_validators(repo_root: Path | None) -> dict[str, object]:
    if not repo_root:
        return {"detected": False}
    info: dict[str, object] = {"detected": True, "root": str(repo_root), "validators": [], "notes": []}
    validators: list[str] = []
    notes: list[str] = []
    verify_arch = repo_root / "scripts" / "verify-arch.ts"
    if verify_arch.exists():
        validators.append("scripts/verify-arch.ts")
        src = verify_arch.read_text(encoding="utf-8", errors="ignore")
        if "only contain SKILL.md and optional 1-level references/*.md" in src:
            notes.append("verify-arch.ts forbids scripts/ and extra dirs inside repo .agents/skills/<name>/")
        if "description:\\s*>-\\n([\\s\\S]+)$" in src or "description: >-" in src:
            notes.append("verify-arch.ts requires description: >- as the last YAML frontmatter key")
    pkg = repo_root / "package.json"
    if pkg.exists():
        try:
            data = json.loads(pkg.read_text(encoding="utf-8"))
            scripts = data.get("scripts", {})
            if isinstance(scripts, dict):
                for key in ("verify:arch", "verify:corpus", "verify", "check", "lint", "test"):
                    if key in scripts:
                        validators.append(f"package.json script:{key}")
        except json.JSONDecodeError:
            pass
    agents_md = repo_root / "AGENTS.md"
    if agents_md.exists():
        lines = len(agents_md.read_text(encoding="utf-8", errors="ignore").strip().splitlines())
        notes.append(f"AGENTS.md present ({lines} lines)")
    if (repo_root / "Makefile").exists():
        validators.append("Makefile")
    if (repo_root / "pyproject.toml").exists():
        validators.append("pyproject.toml")
    info["validators"] = validators
    info["notes"] = notes
    return info


def lint_prose(file_path: Path, text: str, strict_unslop: bool, line_offset: int = 0) -> list[Finding]:
    findings: list[Finding] = []
    rel = str(file_path)
    em_dash_lines: list[int] = []
    for line_no, clean in strip_code_spans(text, line_offset):
        for m in SLOP_VOCAB_RE.finditer(clean):
            findings.append(
                Finding("warn", "unslop.vocab", f"{rel}:{line_no}", f'AI slop or vague term "{m.group(0)}"')
            )
        if CHATBOT_RE.search(clean):
            findings.append(Finding("warn", "unslop.chatbot", f"{rel}:{line_no}", "chatbot filler phrase"))
        if DECORATIVE_EMOJI_RE.search(clean):
            findings.append(Finding("warn", "unslop.emoji", f"{rel}:{line_no}", "decorative emoji in prose"))
        if "—" in clean:
            em_dash_lines.append(line_no)
        if strict_unslop and ("→" in clean or "->" in clean):
            findings.append(Finding("warn", "unslop.arrow", f"{rel}:{line_no}", "arrow symbol in prose"))
    if em_dash_lines:
        sample = ", ".join(str(n) for n in em_dash_lines[:5])
        findings.append(
            Finding(
                "warn",
                "unslop.em-dash",
                rel,
                f"{len(em_dash_lines)} line(s) contain em dash (lines: {sample}); prefer periods or commas",
            )
        )
    return findings


def check_links(file_path: Path, text: str, line_offset: int = 0) -> list[Finding]:
    findings: list[Finding] = []
    for line_no, line in strip_code_spans(text, line_offset):
        for m in LINK_RE.finditer(line):
            target = m.group(1).strip()
            if not target or re.match(r"^(?:https?:|mailto:|file:|#)", target):
                continue
            resolved = (file_path.parent / target).resolve()
            if not resolved.exists():
                findings.append(
                    Finding("error", "link.broken", f"{file_path}:{line_no}", f'broken relative link "{target}"')
                )
    return findings


def check_repo_scripts(file_path: Path, text: str, known_scripts: set[str], line_offset: int = 0) -> list[Finding]:
    if not known_scripts:
        return []
    findings: list[Finding] = []
    for idx, line in enumerate(text.splitlines(), start=1 + line_offset):
        for m in SCRIPT_CMD_RE.finditer(line):
            cmd = m.group(1)
            if cmd not in known_scripts:
                findings.append(
                    Finding(
                        "warn",
                        "cli.unknown-script",
                        f"{file_path}:{idx}",
                        f'script "{cmd}" not found in repo package.json files',
                    )
                )
    return findings


def inspect_skill(
    skill_dir: Path,
    max_lines: int,
    warn_lines: int,
    strict_unslop: bool,
    forbid_scripts: bool,
    known_scripts: set[str],
) -> SkillReport:
    skill_dir = skill_dir.resolve()
    report = SkillReport(name=skill_dir.name, path=str(skill_dir))
    skill_md = skill_dir / "SKILL.md"
    if not skill_md.exists():
        report.findings.append(Finding("error", "layout.missing-skill-md", str(skill_dir), "missing SKILL.md"))
        return report

    text = skill_md.read_text(encoding="utf-8")
    lines = text.strip().splitlines()
    report.skill_lines = len(lines)
    report.skill_tokens_est = max(1, round(len(text) / 3.5))

    fields, key_order, body, body_offset = parse_frontmatter(text)
    if not fields:
        report.findings.append(Finding("error", "fm.missing", str(skill_md), "missing YAML frontmatter"))
    else:
        name = fields.get("name", "")
        if name != skill_dir.name:
            report.findings.append(
                Finding("error", "fm.name-mismatch", str(skill_md), f'name "{name}" != folder "{skill_dir.name}"')
            )
        if name and not NAME_RE.match(name):
            report.findings.append(
                Finding("error", "fm.name-format", str(skill_md), f'invalid skill name format "{name}"')
            )
        if fields.get("disable-model-invocation", "").lower() == "true":
            report.findings.append(
                Finding(
                    "warn",
                    "fm.disable-model-invocation",
                    str(skill_md),
                    "disable-model-invocation: true hides skill from <skills> and $name on Antigravity/T3 Code",
                )
            )
        desc = fields.get("description", "")
        report.description = desc
        report.desc_len = len(desc)
        if not desc:
            report.findings.append(Finding("error", "fm.desc-missing", str(skill_md), "missing description"))
        else:
            if len(desc) > 1024:
                report.findings.append(
                    Finding("error", "fm.desc-too-long", str(skill_md), f"description is {len(desc)} chars (> 1024)")
                )
            elif len(desc) <= 80:
                report.findings.append(
                    Finding("warn", "fm.desc-too-short", str(skill_md), f"description is {len(desc)} chars (<= 80)")
                )
            if "<" in desc or ">" in desc:
                report.findings.append(
                    Finding("error", "fm.desc-angle-brackets", str(skill_md), "description must not contain < or >")
                )
            if "—" in desc:
                report.findings.append(
                    Finding("warn", "unslop.em-dash", str(skill_md), "description contains em dash")
                )
            if key_order and key_order[-1] != "description":
                report.findings.append(
                    Finding("warn", "fm.desc-not-last", str(skill_md), "place description: >- as the last YAML key")
                )

    if report.skill_lines > max_lines:
        report.findings.append(
            Finding("error", "size.skill-lines", str(skill_md), f"SKILL.md has {report.skill_lines} lines (> {max_lines})")
        )
    elif report.skill_lines > warn_lines:
        report.findings.append(
            Finding("warn", "size.skill-lines", str(skill_md), f"SKILL.md has {report.skill_lines} lines (> {warn_lines})")
        )

    allowed_dirs = {"references"} if forbid_scripts else {"references", "scripts"}
    for entry in sorted(skill_dir.iterdir()):
        if entry.name.startswith("."):
            continue
        if entry.name == "SKILL.md":
            continue
        if entry.is_dir() and entry.name in allowed_dirs:
            continue
        report.findings.append(
            Finding(
                "error",
                "layout.stray-entry",
                str(entry),
                f'unexpected entry "{entry.name}" inside skill directory (allowed: SKILL.md, {", ".join(sorted(allowed_dirs))})',
            )
        )

    refs_dir = skill_dir / "references"
    if refs_dir.exists():
        for entry in sorted(refs_dir.iterdir()):
            if entry.name.startswith("."):
                continue
            if not entry.is_file() or entry.suffix != ".md":
                report.findings.append(
                    Finding("error", "layout.ref-depth", str(entry), "references/ may only contain 1-level .md files")
                )
                continue
            report.ref_files.append(entry.name)
            ref_text = entry.read_text(encoding="utf-8")
            report.ref_tokens_est += max(1, round(len(ref_text) / 3.5))
            report.findings.extend(check_links(entry, ref_text))
            report.findings.extend(lint_prose(entry, ref_text, strict_unslop))
            report.findings.extend(check_repo_scripts(entry, ref_text, known_scripts))

    scripts_dir = skill_dir / "scripts"
    if scripts_dir.exists() and not forbid_scripts:
        for entry in sorted(scripts_dir.iterdir()):
            if entry.name.startswith("."):
                continue
            if entry.is_file():
                report.script_files.append(entry.name)

    report.findings.extend(check_links(skill_md, body, body_offset))
    report.findings.extend(lint_prose(skill_md, body, strict_unslop, body_offset))
    report.findings.extend(check_repo_scripts(skill_md, body, known_scripts, body_offset))
    return report


def positive_clause(desc: str) -> str:
    parts = re.split(r"\bDo not (?:use|auto-invoke)\b", desc, maxsplit=1, flags=re.IGNORECASE)
    return parts[0]


def extract_trigger_phrases(desc: str) -> set[str]:
    pos = positive_clause(desc)
    phrases: set[str] = set()
    for paren in re.findall(r"\(([^)]+)\)", pos):
        for piece in re.split(r"[,;/|]", paren):
            cleaned = piece.strip().lower()
            if len(cleaned) >= 3 and cleaned not in STOPWORDS:
                phrases.add(cleaned)
    return phrases


def scan_collisions(reports: list[SkillReport]) -> list[dict[str, object]]:
    phrase_map: dict[str, list[str]] = defaultdict(list)
    for rep in reports:
        for ph in extract_trigger_phrases(rep.description):
            phrase_map[ph].append(rep.name)
    collisions: list[dict[str, object]] = []
    for phrase, owners in sorted(phrase_map.items()):
        unique = sorted(set(owners))
        if len(unique) > 1:
            collisions.append({"phrase": phrase, "skills": unique})
    return collisions


def format_router_block(reports: list[SkillReport]) -> str:
    lines = ["Available skills (frontmatter only):"]
    for idx, rep in enumerate(reports, start=1):
        lines.append(f'{idx}. `{rep.name}`:\n"{rep.description}"')
    return "\n\n".join(lines)


def main() -> int:
    parser = argparse.ArgumentParser(
        description="Deterministic Skill Forge validator, unslop linter, and sibling collision scanner."
    )
    parser.add_argument("target", help="Skill directory (containing SKILL.md) or skills root with --all")
    parser.add_argument("--all", action="store_true", help="Validate all skill subdirectories under target")
    parser.add_argument("--max-lines", type=int, default=220, help="Hard line cap for SKILL.md (default 220)")
    parser.add_argument("--warn-lines", type=int, default=150, help="Warning threshold for SKILL.md (default 150)")
    parser.add_argument("--strict-unslop", action="store_true", help="Also warn on arrow symbols in prose")
    parser.add_argument("--strict", action="store_true", help="Exit non-zero on warnings as well as errors")
    parser.add_argument("--router-block", action="store_true", help="Print frontmatter bundle for blind Trigger Eval")
    parser.add_argument("--json", action="store_true", help="Emit structured JSON output")
    args = parser.parse_args()

    target = Path(args.target).expanduser().resolve()
    if not target.exists():
        print(f"Target not found: {target}", file=sys.stderr)
        return 2

    skill_dirs = (
        sorted(p for p in target.iterdir() if p.is_dir() and not p.name.startswith(".") and (p / "SKILL.md").exists())
        if args.all
        else [target]
    )
    if not skill_dirs:
        print(f"No skill directories with SKILL.md found under: {target}", file=sys.stderr)
        return 2

    repo_root = find_repo_root(skill_dirs[0])
    repo_info = detect_repo_validators(repo_root)
    known_scripts = collect_repo_pkg_scripts(repo_root)
    forbid_scripts = bool(
        repo_root
        and (repo_root / "scripts" / "verify-arch.ts").exists()
        and str(skill_dirs[0]).startswith(str((repo_root / ".agents" / "skills").resolve()))
    )

    reports = [
        inspect_skill(d, args.max_lines, args.warn_lines, args.strict_unslop, forbid_scripts, known_scripts)
        for d in skill_dirs
    ]
    collisions = scan_collisions(reports) if len(reports) > 1 else []
    errors = sum(1 for r in reports for f in r.findings if f.severity == "error")
    warnings = sum(1 for r in reports for f in r.findings if f.severity == "warn")

    if args.router_block:
        print(format_router_block(reports))
        return 0

    if args.json:
        payload = {
            "ok": errors == 0 and (not args.strict or warnings == 0),
            "errors": errors,
            "warnings": warnings,
            "repo": repo_info,
            "collisions": collisions,
            "skills": [
                {
                    "name": r.name,
                    "path": r.path,
                    "desc_len": r.desc_len,
                    "skill_lines": r.skill_lines,
                    "skill_tokens_est": r.skill_tokens_est,
                    "ref_files": r.ref_files,
                    "ref_tokens_est": r.ref_tokens_est,
                    "script_files": r.script_files,
                    "findings": [f.__dict__ for f in r.findings],
                }
                for r in reports
            ],
        }
        print(json.dumps(payload, ensure_ascii=False, indent=2))
    else:
        for r in reports:
            status = "FAIL" if any(f.severity == "error" for f in r.findings) else "PASS"
            print(
                f"[{status}] {r.name}: {r.skill_lines} lines (~{r.skill_tokens_est} tok), "
                f"desc={r.desc_len} chars, refs={len(r.ref_files)} (~{r.ref_tokens_est} tok), "
                f"scripts={len(r.script_files)}"
            )
            for f in r.findings:
                print(f"  {f.severity.upper()} [{f.code}] {f.path}: {f.message}")
        if collisions:
            print("\nSibling trigger phrase overlaps:")
            for c in collisions:
                print(f'  OVERLAP "{c["phrase"]}" -> {", ".join(c["skills"])}')
        if repo_info.get("detected"):
            print(f"\nRepo validators detected at {repo_info['root']}:")
            for v in repo_info.get("validators", []):
                print(f"  - {v}")
            for n in repo_info.get("notes", []):
                print(f"  * {n}")
        print(f"\nSummary: {len(reports)} skill(s), {errors} error(s), {warnings} warning(s)")

    if errors > 0 or (args.strict and warnings > 0):
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
