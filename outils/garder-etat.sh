#!/usr/bin/env bash
# Commits what the automation noted (plans/, etat/) back to the repository, retrying if
# another workflow pushed in between.
set -e
git config user.name "Artistes du Ciel (automatique)"
git config user.email "41898282+github-actions[bot]@users.noreply.github.com"
git add etat plans
if git diff --cached --quiet; then echo "Rien de nouveau à garder."; exit 0; fi
git commit -q -m "$1"
for essai in 1 2 3 4; do
  if git pull -q --rebase && git push -q; then exit 0; fi
  sleep $((essai * 5))
done
exit 1
