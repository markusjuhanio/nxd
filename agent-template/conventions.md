---
id: KI-CONVENTIONS
domain: global
category: conventions
---

# Global conventions

Project facts the rules and skills rely on. Skills read these sections by name: keep the headings, replace every `TODO`, write `none` where a section does not apply.

## Project

- Name: TODO
- What it is (one line): TODO
- Domains (code folder → KI folder): TODO (e.g. `api/` → `docs/ki/api/`)

## Rules

- Input: validate all external input (CLI args, API params, files) against a strict allowlist pattern before use; ✗pass unvalidated input to shell, sed/grep, SQL or file paths.
- Docs: when behavior changes, update the domain KI module, then sync the owner docs with the `update-docs` skill (skip if Owner docs is `none`).
- TODO: project-wide code rules that apply to every domain.

## Secrets

- Never in git: TODO (e.g. `*.env`, keys, tokens, generated data); provide `*.example` instead.
- Never in output, logs, work-log, docs or commits: TODO (e.g. tokens, passwords, keys, emails, customer data). Describe them or use invented example values.
- Passphrases and private keys: TODO (how they are entered, e.g. only at the tool's own prompt, key file path at run time; never in files, arguments or env).

## Git

- Branch and push policy: TODO (e.g. "commit straight to main" or "feature branch + PR").
- Commit style: TODO (e.g. short lowercase imperative subject, one line, no trailers).
- Who commits and pushes: TODO (e.g. "owner" or "agent, after the owner approves the commit message").

## Deploy

- How changes reach production: TODO (command or pipeline), or `none`.
- Who runs it: TODO (e.g. owner).
- Paths that need a deploy: TODO (e.g. everything under `src/`). Changes elsewhere: "Not needed".
- How to confirm what is deployed: TODO (a command whose output the owner pastes), or `none`.

## Local checks

- Commands the agent may run in the workspace: TODO (e.g. `npm run lint`, `npm test`, `tsc --noEmit`, `bash -n <script>`).
- Never run: TODO (commands that change a system: deploy scripts, `sudo`, service restarts, migrations).

## Owner docs

- Location: TODO (e.g. `docs/manual/`), or `none`.
- Language: TODO.
- Files and what each holds: TODO.
- Style: TODO (e.g. concise, worked examples, commands in copyable code blocks).
- Extra rules (on top of `update-docs`): TODO or `none` (e.g. which file gets details, where each kind of change lands).
- No style rewrites by `test-me` (only `test-me`'s wording and example improvements skip these; every factual update from code or KI changes goes in as usual): TODO or `none`.

## Threat model

- TODO: who can reach the system and from where, what protects it, what is open on purpose. Used by `scan-infra`.

## Repo checklist

Mistakes that have happened in this repo. `verify-changes` checks each line. Add a line when a new kind of mistake is found.

- TODO
