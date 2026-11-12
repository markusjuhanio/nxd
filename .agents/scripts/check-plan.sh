#!/bin/bash
# Plan check (docs/workflow.md MODES → Planned). Run on the plan file before asking
# "Proceed? (y/n)": every required section must exist as a heading and have content;
# a section that says only "none" must also give a reason ("none — <reason>").
# Checks structure only, not whether the content is right: the owner still reads the plan.
# Usage: check-plan.sh <plan-file>
# Portable: bash 3.2 and BSD tools (macOS) as well as GNU tools.
set -euo pipefail

case "${1:-}" in
  -h|--help|"") echo "usage: check-plan.sh <plan-file>"; [ -n "${1:-}" ]; exit $? ;;
esac
PLAN=$1
[ -f "$PLAN" ] || { echo "plan file not found: $PLAN"; exit 1; }

# heading prefixes, lowercase; a heading matches when its text starts with one of them
SECTIONS="files to change|docs to update|couplings|success criteria|tests|limits"

awk -v sections="$SECTIONS" '
  function flush() {
    if (cur == "") return
    if (lines[cur] == 0)                       problem[cur] = "is empty"
    else if (lines[cur] == 1 && bare[cur] == 1) problem[cur] = "says \"none\" without a reason"
  }
  BEGIN { n = split(sections, want, "|"); cur = "" }
  /^#+[ \t]/ {
    level = match($0, /[^#]/) - 1
    text = tolower($0); sub(/^#+[ \t]+/, "", text)
    hit = ""
    for (i = 1; i <= n; i++) if (index(text, want[i]) == 1) hit = want[i]
    if (hit == "" && cur != "" && level > curlevel) { lines[cur]++; next }   # subheading inside a section counts as content
    flush()
    if (hit != "") { cur = hit; curlevel = level; seen[hit] = 1; lines[hit] = 0; bare[hit] = 0; next }
    cur = ""; next
  }
  cur != "" && /[^ \t]/ {
    lines[cur]++
    t = tolower($0); gsub(/^[ \t>*+-]+|[ \t.`*_]+$/, "", t)
    if (t == "none") bare[cur] = 1
  }
  END {
    flush(); bad = 0
    for (i = 1; i <= n; i++) {
      s = want[i]
      if (!(s in seen))       { print "missing section: " s; bad = 1 }
      else if (s in problem)  { print "section \"" s "\" " problem[s]; bad = 1 }
    }
    if (bad) { print "plan not ok: fix the plan file and run check-plan.sh again"; exit 1 }
    print "plan ok"
  }
' "$PLAN"
