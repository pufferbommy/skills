#!/usr/bin/env bun
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, extname, join, resolve } from "node:path";

const SLOP_VOCAB_RE =
  /\b(additionally|crucial|delve|enhance|foster|landscape|pivotal|showcase|testament|underscore|vibrant|utilize|leverage|substrate|wedge|vector|nexus|primitive|scaffolding|paradigm|ratchet|north star|flywheel|serves as|stands as|boasts|in order to|it is important to note)\b/gi;
const CHATBOT_RE = /\b(i hope this helps|let me know if|feel free to)\b/i;
const DECORATIVE_EMOJI_RE = /[\u{1F300}-\u{1FAFF}]/u;
const LINK_RE = /\[[^\]]+\]\(([^)#]+)(?:#[^)]*)?\)/g;
const SCRIPT_CMD_RE = /\b(?:bun|npm|pnpm)\s+run\s+([a-z0-9-]+(?::[a-z0-9-]+)?)(?!\*|:\*)\b/g;
const NAME_RE = /^[a-z0-9][a-z0-9-]{0,63}$/;
const STOPWORDS = new Set([
  "use",
  "when",
  "whenever",
  "asked",
  "user",
  "thai",
  "english",
  "skill",
  "skills",
  "workflow",
  "local",
  "global",
  "repo",
  "files",
  "file",
  "code",
  "edits",
  "edit",
  "pure",
  "only",
  "explicitly",
  "invoked",
  "including",
  "even",
  "without",
  "not",
  "do",
  "for",
  "and",
  "or",
  "the",
  "with",
  "from",
  "that",
  "this",
  "any",
  "all",
  "run",
  "check",
  "checks",
  "new",
  "make",
  "help",
  "helps",
  "using",
  "agent",
  "agents",
  "monorepo",
  "studio",
  "channel",
  "channels",
  "episode",
  "episodes",
  "json",
  "md",
  "src",
  "scripts",
  "packages",
  "hooks",
]);

type Severity = "error" | "warn";

type Finding = {
  readonly severity: Severity;
  readonly code: string;
  readonly path: string;
  readonly message: string;
};

type SkillReport = {
  readonly name: string;
  readonly path: string;
  descLen: number;
  skillLines: number;
  skillTokensEst: number;
  avgBodyLineChars: number;
  readonly refFiles: string[];
  refTokensEst: number;
  readonly scriptFiles: string[];
  description: string;
  readonly findings: Finding[];
};

type RepoInfo = {
  readonly detected: boolean;
  readonly root?: string;
  readonly validators?: readonly string[];
  readonly notes?: readonly string[];
};

type Collision = {
  readonly phrase: string;
  readonly skills: readonly string[];
};

type CliOptions = {
  readonly target: string;
  readonly all: boolean;
  readonly maxLines: number;
  readonly warnLines: number;
  readonly maxTokens: number;
  readonly warnTokens: number;
  readonly warnRefTokens: number;
  readonly warnDescChars: number;
  readonly strictUnslop: boolean;
  readonly strict: boolean;
  readonly routerBlock: boolean;
  readonly json: boolean;
};

function propOf(value: unknown, key: string): unknown {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return undefined;
  return Object.getOwnPropertyDescriptor(value, key)?.value;
}

function expandUser(raw: string): string {
  if (raw === "~") return homedir();
  if (raw.startsWith("~/")) return join(homedir(), raw.slice(2));
  return raw;
}

function estimateTokens(text: string): number {
  let thai = 0;
  for (const ch of text) {
    const code = ch.charCodeAt(0);
    if (code >= 0x0e00 && code <= 0x0e7f) thai += 1;
  }
  const other = text.length - thai;
  return Math.max(1, Math.round(thai / 1.8 + other / 4.0));
}

function stripCodeSpans(markdown: string, lineOffset = 0): readonly (readonly [number, string])[] {
  let inFence = false;
  const out: (readonly [number, string])[] = [];
  const lines = markdown.split(/\r?\n/);
  for (let idx = 0; idx < lines.length; idx += 1) {
    const line = lines[idx] ?? "";
    if (line.trim().startsWith("```")) {
      inFence = !inFence;
      continue;
    }
    if (inFence) continue;
    out.push([idx + 1 + lineOffset, line.replace(/`[^`]*`/g, "")]);
  }
  return out;
}

function parseFrontmatter(text: string): {
  readonly fields: Readonly<Record<string, string>>;
  readonly keyOrder: readonly string[];
  readonly body: string;
  readonly bodyOffset: number;
} {
  const match = /^---\n([\s\S]*?)\n---\n?/.exec(text);
  if (!match) {
    return { fields: {}, keyOrder: [], body: text, bodyOffset: 0 };
  }
  const raw = match[1] ?? "";
  const body = text.slice(match[0].length);
  const bodyOffset = (match[0].match(/\n/g) ?? []).length;
  const fields: Record<string, string> = {};
  const keyOrder: string[] = [];
  const lines = raw.split(/\r?\n/);
  let i = 0;
  while (i < lines.length) {
    const line = lines[i] ?? "";
    const m = /^([A-Za-z0-9_-]+):\s*(.*)$/.exec(line);
    if (!m) {
      i += 1;
      continue;
    }
    const key = m[1] ?? "";
    const val = (m[2] ?? "").trim();
    keyOrder.push(key);
    if (val === ">-" || val === ">" || val === "|-" || val === "|") {
      const block: string[] = [];
      i += 1;
      while (i < lines.length) {
        const nextLine = lines[i] ?? "";
        if (!nextLine.startsWith("  ") && nextLine.trim() !== "") break;
        const trimmed = nextLine.trim();
        if (trimmed) block.push(trimmed);
        i += 1;
      }
      fields[key] = block.join(" ").replace(/\s+/g, " ").trim();
      continue;
    }
    fields[key] = val.replace(/^["']|["']$/g, "");
    i += 1;
  }
  return { fields, keyOrder, body, bodyOffset };
}

function findRepoRoot(start: string): string | undefined {
  let cur = resolve(start);
  while (true) {
    if (existsSync(join(cur, ".git"))) return cur;
    const parent = dirname(cur);
    if (parent === cur) return undefined;
    cur = parent;
  }
}

function readScriptKeys(pkgPath: string): readonly string[] {
  if (!existsSync(pkgPath)) return [];
  try {
    const data: unknown = JSON.parse(readFileSync(pkgPath, "utf8"));
    const scripts = propOf(data, "scripts");
    if (typeof scripts !== "object" || scripts === null || Array.isArray(scripts)) return [];
    return Object.keys(scripts);
  } catch {
    return [];
  }
}

function collectRepoPkgScripts(repoRoot: string | undefined): ReadonlySet<string> {
  const known = new Set<string>();
  if (!repoRoot) return known;
  for (const key of readScriptKeys(join(repoRoot, "package.json"))) known.add(key);
  for (const sub of ["packages", "channels", "apps"] as const) {
    const parent = join(repoRoot, sub);
    if (!existsSync(parent)) continue;
    for (const ent of readdirSync(parent, { withFileTypes: true })) {
      if (!ent.isDirectory()) continue;
      for (const key of readScriptKeys(join(parent, ent.name, "package.json"))) known.add(key);
    }
  }
  return known;
}

function detectRepoValidators(repoRoot: string | undefined): RepoInfo {
  if (!repoRoot) return { detected: false };
  const validators: string[] = [];
  const notes: string[] = [];
  const verifyArch = join(repoRoot, "scripts", "verify-arch.ts");
  if (existsSync(verifyArch)) {
    validators.push("scripts/verify-arch.ts");
    const src = readFileSync(verifyArch, "utf8");
    if (src.includes("only contain SKILL.md and optional 1-level references/*.md")) {
      notes.push("verify-arch.ts forbids scripts/ and extra dirs inside repo .agents/skills/<name>/");
    }
    if (src.includes("description:\\s*>-\\n([\\s\\S]+)$") || src.includes("description: >-")) {
      notes.push("verify-arch.ts requires description: >- as the last YAML frontmatter key");
    }
  }
  const pkgScripts = new Set(readScriptKeys(join(repoRoot, "package.json")));
  for (const key of ["verify:arch", "verify:corpus", "verify", "check", "lint", "test"] as const) {
    if (pkgScripts.has(key)) validators.push(`package.json script:${key}`);
  }
  const agentsMd = join(repoRoot, "AGENTS.md");
  if (existsSync(agentsMd)) {
    const lineCount = readFileSync(agentsMd, "utf8").trim().split(/\r?\n/).length;
    notes.push(`AGENTS.md present (${lineCount} lines)`);
  }
  if (existsSync(join(repoRoot, "Makefile"))) validators.push("Makefile");
  if (existsSync(join(repoRoot, "pyproject.toml"))) validators.push("pyproject.toml");
  return { detected: true, root: repoRoot, validators, notes };
}

function lintProse(filePath: string, text: string, strictUnslop: boolean, lineOffset = 0): Finding[] {
  const findings: Finding[] = [];
  const emDashLines: number[] = [];
  for (const [lineNo, clean] of stripCodeSpans(text, lineOffset)) {
    SLOP_VOCAB_RE.lastIndex = 0;
    for (const m of clean.matchAll(SLOP_VOCAB_RE)) {
      findings.push({
        severity: "warn",
        code: "unslop.vocab",
        path: `${filePath}:${lineNo}`,
        message: `AI slop or vague term "${m[0]}"`,
      });
    }
    if (CHATBOT_RE.test(clean)) {
      findings.push({
        severity: "warn",
        code: "unslop.chatbot",
        path: `${filePath}:${lineNo}`,
        message: "chatbot filler phrase",
      });
    }
    if (DECORATIVE_EMOJI_RE.test(clean)) {
      findings.push({
        severity: "warn",
        code: "unslop.emoji",
        path: `${filePath}:${lineNo}`,
        message: "decorative emoji in prose",
      });
    }
    if (clean.includes("—")) emDashLines.push(lineNo);
    if (strictUnslop && (clean.includes("→") || clean.includes("->"))) {
      findings.push({
        severity: "warn",
        code: "unslop.arrow",
        path: `${filePath}:${lineNo}`,
        message: "arrow symbol in prose",
      });
    }
  }
  if (emDashLines.length > 0) {
    const sample = emDashLines.slice(0, 5).join(", ");
    findings.push({
      severity: "warn",
      code: "unslop.em-dash",
      path: filePath,
      message: `${emDashLines.length} line(s) contain em dash (lines: ${sample}); prefer periods or commas`,
    });
  }
  return findings;
}

function checkLinks(filePath: string, text: string, lineOffset = 0): Finding[] {
  const findings: Finding[] = [];
  for (const [lineNo, line] of stripCodeSpans(text, lineOffset)) {
    for (const m of line.matchAll(LINK_RE)) {
      const target = (m[1] ?? "").trim();
      if (!target || /^(?:https?:|mailto:|file:|#)/.test(target)) continue;
      const resolved = resolve(dirname(filePath), target);
      if (!existsSync(resolved)) {
        findings.push({
          severity: "error",
          code: "link.broken",
          path: `${filePath}:${lineNo}`,
          message: `broken relative link "${target}"`,
        });
      }
    }
  }
  return findings;
}

function checkRepoScripts(
  filePath: string,
  text: string,
  knownScripts: ReadonlySet<string>,
  lineOffset = 0,
): Finding[] {
  if (knownScripts.size === 0) return [];
  const findings: Finding[] = [];
  const lines = text.split(/\r?\n/);
  for (let idx = 0; idx < lines.length; idx += 1) {
    const line = lines[idx] ?? "";
    for (const m of line.matchAll(SCRIPT_CMD_RE)) {
      const cmd = m[1] ?? "";
      if (cmd && !knownScripts.has(cmd)) {
        findings.push({
          severity: "warn",
          code: "cli.unknown-script",
          path: `${filePath}:${idx + 1 + lineOffset}`,
          message: `script "${cmd}" not found in repo package.json files`,
        });
      }
    }
  }
  return findings;
}

function inspectSkill(
  skillDirRaw: string,
  opts: CliOptions,
  forbidScripts: boolean,
  knownScripts: ReadonlySet<string>,
): SkillReport {
  const skillDir = resolve(skillDirRaw);
  const nameFromDir = skillDir.split("/").pop() ?? skillDir;
  const report: SkillReport = {
    name: nameFromDir,
    path: skillDir,
    descLen: 0,
    skillLines: 0,
    skillTokensEst: 0,
    avgBodyLineChars: 0,
    refFiles: [],
    refTokensEst: 0,
    scriptFiles: [],
    description: "",
    findings: [],
  };

  const skillMd = join(skillDir, "SKILL.md");
  if (!existsSync(skillMd)) {
    report.findings.push({
      severity: "error",
      code: "layout.missing-skill-md",
      path: skillDir,
      message: "missing SKILL.md",
    });
    return report;
  }

  const text = readFileSync(skillMd, "utf8");
  const lines = text.trim().split(/\r?\n/);
  report.skillLines = lines.length;
  report.skillTokensEst = estimateTokens(text);

  const { fields, keyOrder, body, bodyOffset } = parseFrontmatter(text);
  const bodyNonEmpty = body.split(/\r?\n/).filter((l) => l.trim().length > 0);
  if (bodyNonEmpty.length > 0) {
    const totalChars = bodyNonEmpty.reduce((sum, l) => sum + l.length, 0);
    report.avgBodyLineChars = Math.round(totalChars / bodyNonEmpty.length);
  }

  if (Object.keys(fields).length === 0) {
    report.findings.push({
      severity: "error",
      code: "fm.missing",
      path: skillMd,
      message: "missing YAML frontmatter",
    });
  } else {
    const name = fields.name ?? "";
    if (name !== nameFromDir) {
      report.findings.push({
        severity: "error",
        code: "fm.name-mismatch",
        path: skillMd,
        message: `name "${name}" != folder "${nameFromDir}"`,
      });
    }
    if (name && !NAME_RE.test(name)) {
      report.findings.push({
        severity: "error",
        code: "fm.name-format",
        path: skillMd,
        message: `invalid skill name format "${name}"`,
      });
    }
    if ((fields["disable-model-invocation"] ?? "").toLowerCase() === "true") {
      report.findings.push({
        severity: "warn",
        code: "fm.disable-model-invocation",
        path: skillMd,
        message: "disable-model-invocation: true hides skill from <skills> and $name on Antigravity/T3 Code",
      });
    }
    const desc = fields.description ?? "";
    report.description = desc;
    report.descLen = desc.length;
    if (!desc) {
      report.findings.push({
        severity: "error",
        code: "fm.desc-missing",
        path: skillMd,
        message: "missing description",
      });
    } else {
      if (desc.length > 1024) {
        report.findings.push({
          severity: "error",
          code: "fm.desc-too-long",
          path: skillMd,
          message: `description is ${desc.length} chars (> 1024)`,
        });
      } else if (desc.length > opts.warnDescChars) {
        report.findings.push({
          severity: "warn",
          code: "fm.desc-bloat",
          path: skillMd,
          message: `description is ${desc.length} chars (> ${opts.warnDescChars}); trim to reduce always-on <skills> tokens`,
        });
      } else if (desc.length <= 80) {
        report.findings.push({
          severity: "warn",
          code: "fm.desc-too-short",
          path: skillMd,
          message: `description is ${desc.length} chars (<= 80)`,
        });
      }
      if (desc.includes("<") || desc.includes(">")) {
        report.findings.push({
          severity: "error",
          code: "fm.desc-angle-brackets",
          path: skillMd,
          message: "description must not contain < or >",
        });
      }
      if (desc.includes("—")) {
        report.findings.push({
          severity: "warn",
          code: "unslop.em-dash",
          path: skillMd,
          message: "description contains em dash",
        });
      }
      if (keyOrder.length > 0 && keyOrder[keyOrder.length - 1] !== "description") {
        report.findings.push({
          severity: "warn",
          code: "fm.desc-not-last",
          path: skillMd,
          message: "place description: >- as the last YAML key",
        });
      }
    }
  }

  if (report.skillLines > opts.maxLines) {
    report.findings.push({
      severity: "error",
      code: "size.skill-lines",
      path: skillMd,
      message: `SKILL.md has ${report.skillLines} lines (> ${opts.maxLines})`,
    });
  } else if (report.skillLines > opts.warnLines) {
    report.findings.push({
      severity: "warn",
      code: "size.skill-lines",
      path: skillMd,
      message: `SKILL.md has ${report.skillLines} lines (> ${opts.warnLines})`,
    });
  }

  if (report.skillTokensEst > opts.maxTokens) {
    report.findings.push({
      severity: "error",
      code: "size.skill-tokens",
      path: skillMd,
      message: `SKILL.md is ~${report.skillTokensEst} est tokens (> ${opts.maxTokens})`,
    });
  } else if (report.skillTokensEst > opts.warnTokens) {
    report.findings.push({
      severity: "warn",
      code: "size.skill-tokens",
      path: skillMd,
      message: `SKILL.md is ~${report.skillTokensEst} est tokens (> ${opts.warnTokens}); trim or move details to references/`,
    });
  }

  if (report.avgBodyLineChars > 240) {
    report.findings.push({
      severity: "warn",
      code: "size.wall-of-text",
      path: skillMd,
      message: `average body line is ${report.avgBodyLineChars} chars (> 240); break dense paragraphs and cut bloat`,
    });
  }

  const allowedDirs = forbidScripts ? new Set(["references"]) : new Set(["references", "scripts"]);
  for (const ent of readdirSync(skillDir, { withFileTypes: true }).toSorted((a, b) => a.name.localeCompare(b.name))) {
    if (ent.name.startsWith(".") || ent.name === "SKILL.md") continue;
    if (ent.isDirectory() && allowedDirs.has(ent.name)) continue;
    report.findings.push({
      severity: "error",
      code: "layout.stray-entry",
      path: join(skillDir, ent.name),
      message: `unexpected entry "${ent.name}" inside skill directory (allowed: SKILL.md, ${[...allowedDirs].toSorted().join(", ")})`,
    });
  }

  const refsDir = join(skillDir, "references");
  if (existsSync(refsDir)) {
    for (const ent of readdirSync(refsDir, { withFileTypes: true }).toSorted((a, b) => a.name.localeCompare(b.name))) {
      if (ent.name.startsWith(".")) continue;
      const entryPath = join(refsDir, ent.name);
      if (!ent.isFile() || extname(ent.name) !== ".md") {
        report.findings.push({
          severity: "error",
          code: "layout.ref-depth",
          path: entryPath,
          message: "references/ may only contain 1-level .md files",
        });
        continue;
      }
      report.refFiles.push(ent.name);
      const refText = readFileSync(entryPath, "utf8");
      report.refTokensEst += estimateTokens(refText);
      report.findings.push(...checkLinks(entryPath, refText));
      report.findings.push(...lintProse(entryPath, refText, opts.strictUnslop));
      report.findings.push(...checkRepoScripts(entryPath, refText, knownScripts));
    }
    if (report.refTokensEst > opts.warnRefTokens) {
      report.findings.push({
        severity: "warn",
        code: "size.ref-tokens",
        path: refsDir,
        message: `references/ total is ~${report.refTokensEst} est tokens (> ${opts.warnRefTokens}); cut redundant prose`,
      });
    }
  }

  const scriptsDir = join(skillDir, "scripts");
  if (existsSync(scriptsDir) && !forbidScripts) {
    for (const ent of readdirSync(scriptsDir, { withFileTypes: true }).toSorted((a, b) =>
      a.name.localeCompare(b.name),
    )) {
      if (!ent.name.startsWith(".") && ent.isFile()) report.scriptFiles.push(ent.name);
    }
  }

  report.findings.push(...checkLinks(skillMd, body, bodyOffset));
  report.findings.push(...lintProse(skillMd, body, opts.strictUnslop, bodyOffset));
  report.findings.push(...checkRepoScripts(skillMd, body, knownScripts, bodyOffset));
  return report;
}

function extractTriggerPhrases(desc: string): ReadonlySet<string> {
  const pos = desc.split(/\bDo not (?:use|auto-invoke)\b/i)[0] ?? desc;
  const phrases = new Set<string>();
  for (const paren of pos.matchAll(/\(([^)]+)\)/g)) {
    const inner = paren[1] ?? "";
    for (const piece of inner.split(/[,;/|]/)) {
      const cleaned = piece.trim().toLowerCase();
      if (cleaned.length >= 3 && !STOPWORDS.has(cleaned)) phrases.add(cleaned);
    }
  }
  return phrases;
}

function scanCollisions(reports: readonly SkillReport[]): readonly Collision[] {
  const phraseMap = new Map<string, Set<string>>();
  for (const rep of reports) {
    for (const ph of extractTriggerPhrases(rep.description)) {
      const owners = phraseMap.get(ph) ?? new Set<string>();
      owners.add(rep.name);
      phraseMap.set(ph, owners);
    }
  }
  const out: Collision[] = [];
  for (const [phrase, owners] of [...phraseMap.entries()].toSorted(([a], [b]) => a.localeCompare(b))) {
    if (owners.size > 1) {
      out.push({ phrase, skills: [...owners].toSorted() });
    }
  }
  return out;
}

function formatRouterBlock(reports: readonly SkillReport[]): string {
  const lines = ["Available skills (frontmatter only):"];
  for (const [idx, rep] of reports.entries()) {
    lines.push(`${idx + 1}. \`${rep.name}\`:\n"${rep.description}"`);
  }
  return lines.join("\n\n");
}

function parseIntArg(flag: string, raw: string | undefined): number {
  const n = Number(raw);
  if (!raw || !Number.isInteger(n) || n <= 0) {
    throw new Error(`${flag} requires a positive integer`);
  }
  return n;
}

function parseArgs(argv: readonly string[]): CliOptions {
  let target = "";
  let all = false;
  let maxLines = 220;
  let warnLines = 120;
  let maxTokens = 2500;
  let warnTokens = 1600;
  let warnRefTokens = 5000;
  let warnDescChars = 500;
  let strictUnslop = false;
  let strict = false;
  let routerBlock = false;
  let json = false;

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i] ?? "";
    switch (arg) {
      case "--all":
        all = true;
        break;
      case "--strict-unslop":
        strictUnslop = true;
        break;
      case "--strict":
        strict = true;
        break;
      case "--router-block":
        routerBlock = true;
        break;
      case "--json":
        json = true;
        break;
      case "--max-lines":
        maxLines = parseIntArg(arg, argv[++i]);
        break;
      case "--warn-lines":
        warnLines = parseIntArg(arg, argv[++i]);
        break;
      case "--max-tokens":
        maxTokens = parseIntArg(arg, argv[++i]);
        break;
      case "--warn-tokens":
        warnTokens = parseIntArg(arg, argv[++i]);
        break;
      case "--warn-ref-tokens":
        warnRefTokens = parseIntArg(arg, argv[++i]);
        break;
      case "--warn-desc-chars":
        warnDescChars = parseIntArg(arg, argv[++i]);
        break;
      case "-h":
      case "--help":
        process.stdout.write(
          "Usage: bun check_skill.ts [options] <skill-dir|skills-root>\n" +
            "Options: --all --strict --strict-unslop --router-block --json " +
            "--max-lines N --warn-lines N --max-tokens N --warn-tokens N --warn-ref-tokens N --warn-desc-chars N\n",
        );
        return process.exit(0);
      default:
        if (arg.startsWith("-")) throw new Error(`Unknown flag: ${arg}`);
        if (target) throw new Error(`Unexpected extra positional argument: ${arg}`);
        target = arg;
        break;
    }
  }
  if (!target) throw new Error("Missing required target skill directory");
  return {
    target,
    all,
    maxLines,
    warnLines,
    maxTokens,
    warnTokens,
    warnRefTokens,
    warnDescChars,
    strictUnslop,
    strict,
    routerBlock,
    json,
  };
}

function main(): number {
  let opts: CliOptions;
  try {
    opts = parseArgs(Bun.argv.slice(2));
  } catch (err) {
    process.stderr.write(`${err instanceof Error ? err.message : String(err)}\n`);
    return 2;
  }

  const target = resolve(expandUser(opts.target));
  if (!existsSync(target) || !statSync(target).isDirectory()) {
    process.stderr.write(`Target not found: ${target}\n`);
    return 2;
  }

  const skillDirs = opts.all
    ? readdirSync(target, { withFileTypes: true })
        .filter((e) => e.isDirectory() && !e.name.startsWith(".") && existsSync(join(target, e.name, "SKILL.md")))
        .map((e) => join(target, e.name))
        .toSorted()
    : [target];

  const firstDir = skillDirs[0];
  if (!firstDir) {
    process.stderr.write(`No skill directories with SKILL.md found under: ${target}\n`);
    return 2;
  }

  const repoRoot = findRepoRoot(firstDir);
  const repoInfo = detectRepoValidators(repoRoot);
  const knownScripts = collectRepoPkgScripts(repoRoot);
  const forbidScripts = Boolean(
    repoRoot &&
      existsSync(join(repoRoot, "scripts", "verify-arch.ts")) &&
      resolve(firstDir).startsWith(resolve(join(repoRoot, ".agents", "skills"))),
  );

  const reports = skillDirs.map((d) => inspectSkill(d, opts, forbidScripts, knownScripts));
  const collisions = reports.length > 1 ? scanCollisions(reports) : [];
  const errors = reports.reduce((n, r) => n + r.findings.filter((f) => f.severity === "error").length, 0);
  const warnings = reports.reduce((n, r) => n + r.findings.filter((f) => f.severity === "warn").length, 0);

  if (opts.routerBlock) {
    process.stdout.write(`${formatRouterBlock(reports)}\n`);
    return 0;
  }

  if (opts.json) {
    const payload = {
      ok: errors === 0 && (!opts.strict || warnings === 0),
      errors,
      warnings,
      repo: repoInfo,
      collisions,
      skills: reports.map((r) => ({
        name: r.name,
        path: r.path,
        desc_len: r.descLen,
        skill_lines: r.skillLines,
        skill_tokens_est: r.skillTokensEst,
        avg_body_line_chars: r.avgBodyLineChars,
        ref_files: r.refFiles,
        ref_tokens_est: r.refTokensEst,
        script_files: r.scriptFiles,
        findings: r.findings,
      })),
    };
    process.stdout.write(`${JSON.stringify(payload, null, 2)}\n`);
  } else {
    for (const r of reports) {
      const status = r.findings.some((f) => f.severity === "error") ? "FAIL" : "PASS";
      process.stdout.write(
        `[${status}] ${r.name}: ${r.skillLines} lines (~${r.skillTokensEst} tok, avg ${r.avgBodyLineChars} ch/ln), ` +
          `desc=${r.descLen} chars, refs=${r.refFiles.length} (~${r.refTokensEst} tok), scripts=${r.scriptFiles.length}\n`,
      );
      for (const f of r.findings) {
        process.stdout.write(`  ${f.severity.toUpperCase()} [${f.code}] ${f.path}: ${f.message}\n`);
      }
    }
    if (collisions.length > 0) {
      process.stdout.write("\nSibling trigger phrase overlaps:\n");
      for (const c of collisions) {
        process.stdout.write(`  OVERLAP "${c.phrase}" -> ${c.skills.join(", ")}\n`);
      }
    }
    if (repoInfo.detected) {
      process.stdout.write(`\nRepo validators detected at ${repoInfo.root}:\n`);
      for (const v of repoInfo.validators ?? []) process.stdout.write(`  - ${v}\n`);
      for (const n of repoInfo.notes ?? []) process.stdout.write(`  * ${n}\n`);
    }
    process.stdout.write(`\nSummary: ${reports.length} skill(s), ${errors} error(s), ${warnings} warning(s)\n`);
  }

  return errors > 0 || (opts.strict && warnings > 0) ? 1 : 0;
}

process.exit(main());
