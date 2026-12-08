# Every command for this project. Run `just` to list them. Tools come from mise (mise.toml, mise.development.toml).
# Seed skeleton: each recipe says so until the project's stack fills it in.

# List recipes
default:
    @just --list

# Install all dependencies from the lockfiles (run once, and after pulling)
setup:
    npm ci --no-fund --no-audit
    npx playwright-core install chromium-headless-shell

# Run the app in dev mode
dev:
    node server/index.js

# Lint, typecheck, and test: run before every PR
check: lint typecheck test test-browser

# What CI runs: `check` without the browser tests (those run locally only)
check-ci: lint typecheck test

# Run all tests
test:
    node --test "test/*.test.js" "server/*.test.js"

# Browser tests: the maker in headless Chromium (test/browser/*.browser.mjs; the browser comes from `just setup`)
test-browser:
    node --test --test-concurrency=1 test/browser/*.browser.mjs

# Lint: JSON parses, JS and index.html scripts compile, Node pins match (tools/check.mjs)
lint:
    node tools/check.mjs

# Typecheck
typecheck:
    @echo "typecheck: nothing to typecheck yet"

# Fix formatting and safe lint issues
fmt:
    @echo "fmt: nothing to format yet"

# Create or update the GitHub labels in .github/labels.txt (safe to re-run)
labels:
    #!/usr/bin/env bash
    set -euo pipefail
    while IFS='|' read -r name color desc; do
      [[ -z "$name" || "$name" == \#* ]] && continue
      gh label create "$name" --color "$color" --description "$desc" --force
    done < .github/labels.txt
