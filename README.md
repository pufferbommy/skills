# skills

Personal global Agent Skills managed via [`skills`](https://skills.sh/).

## Skills in this repo

- `skill-forge` — Full-lifecycle engineering, auditing, prose polishing, and blind benchmarking for Agent Skills (`SKILL.md`, `references/*.md`, and bundled `scripts/check_skill.py`).

## Install

Install skills from this repository globally:

```bash
npx skills add pufferbommy/skills -g
```

Or restore the full global skill set (including third-party packs):

```bash
./install.sh
```

### Third-party skills tracked in `install.sh`

- `backnotprop/pstack`
- `anthropics/skills` (`skill-creator`)
