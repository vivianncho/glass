#!/bin/sh
# Owner tool: have Claude invent a brand-new game for a day that has none (same as Manage -> "Invent a game").
# Usage: ./scripts/fill-day.sh YYYY-MM-DD [YYYY-MM-DD ...]
# Reads ADMIN_KEY from .env.local and never prints it. Each fill costs about $0.10-0.20 of Claude API use.
set -eu
cd "$(dirname "$0")/.."
A=$(sed -n 's/^ADMIN_KEY=//p' .env.local | tr -d '"'"'"'\r')
[ -n "$A" ] || { echo "no ADMIN_KEY in .env.local" >&2; exit 1; }
[ $# -gt 0 ] || { echo "usage: $0 YYYY-MM-DD ..." >&2; exit 1; }
for d in "$@"; do
  echo "$d" | grep -Eq '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' || { echo "bad day: $d" >&2; exit 1; }
  printf '%s: ' "$d"
  curl -s -X POST -H 'Content-Type: application/json' -d "{\"fill\":true,\"day\":\"$d\",\"admin\":\"$A\"}" https://glasstimul.vercel.app/api/build
  echo
done
