# Every command for this project. Run `just` to list them. Tools come from mise (mise.toml).
# Seed skeleton: each recipe says so until the project's stack fills it in.

# List recipes
default:
    @just --list

# Install all dependencies from the lockfiles (run once, and after pulling)
setup:
    @echo "setup: no dependencies yet"

# Run the app in dev mode
dev:
    node server/index.js

# Lint, typecheck, and test: run before every PR
check: lint typecheck test

# Run all tests
test:
    node --test

# Lint and format check (no changes)
lint:
    #!/usr/bin/env bash
    set -euo pipefail
    # Railway reads the Node version from package.json, mise from mise.toml: they must match.
    pkg=$(node -p 'require("./package.json").engines.node')
    mse=$(sed -n 's/^node = "\(.*\)"/\1/p' mise.toml)
    [[ "$pkg" == "$mse" ]] || { echo "Node pins differ: package.json $pkg, mise.toml $mse"; exit 1; }
    echo "lint: Node pins match ($pkg); more checks in #6"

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
