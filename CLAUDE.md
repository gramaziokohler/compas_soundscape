# CLAUDE.md — Sound is blue

Global rules are in `AGENTS.md`.

@AGENTS.md

Product term → file and symbol (look here before grepping):

@docs/agents/GLOSSARY.md

## Rules

Rules live in `.cursor/rules/*.mdc` (single source of truth, also read by Cursor).
`python scripts/sync_claude_rules.py` generates `.claude/rules/*.md` from them:
- each `alwaysApply: true` rule (`global`, `run-app-when-debugging`) as a full copy, loaded at session start;
- each glob-scoped rule as a pointer with `paths:`, loaded when you touch matching files.
Never hand-edit `.claude/rules/`: edit the `.mdc`, rerun the script (`--check` reports drift).

## Keeping rules current

Follow the `devflow:rules-upkeep` skill: update a rule only for a fact verified in this session (a new local
server or port, a command that works where the documented one fails, a moved path, a pitfall), with the
smallest diff, in the file the skill names. The devflow hook asks the user before every edit to a rules or
instructions file; subagents never edit them and report `Rule suggestion:` lines instead.
