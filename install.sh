#!/usr/bin/env bash
set -euo pipefail

# Self-authored skills
npx -y skills add pufferbommy/skills -g -s '*' -y

# Third-party global skills
npx -y skills add backnotprop/pstack -g -s '*' -y
npx -y skills add anthropics/skills -g -s skill-creator -y
