#!/bin/bash
set -euo pipefail

# Preserve the runtime selected by mise and the CLI launcher.
if [ -f "$HOME/.zshrc" ]; then
  export PATH="$PATH:$HOME/.local/bin:/opt/homebrew/bin:/usr/local/bin"
fi

script_dir="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
root_dir="$(dirname "$script_dir")"
projects_yaml="$root_dir/projects.yaml"

has_tty() { { : </dev/tty; } 2>/dev/null; }

for argument in "$@"; do
  case "$argument" in
    -h|--help)
      printf 'Usage: %s\n\n' "$(basename "$0")"
      exit 0
      ;;
    *)
      printf 'unknown option: %s (try --help)\n' "$argument" >&2
      exit 1
      ;;
  esac
done

# Colors
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[0;33m'
NC='\033[0m'

echo "=== startup-factory init ==="
echo ""

# --- Phase 1: Tool-Check ---
echo "Checking required tools..."
missing=0

for tool in startup uv gh git yq mise; do
  if command -v "$tool" &>/dev/null; then
    version=$("$tool" --version 2>/dev/null | head -1 || echo "installed")
    echo -e "  ${GREEN}✓${NC} $tool ($version)"
  else
    echo -e "  ${RED}✗${NC} $tool — not found in PATH"
    missing=$((missing + 1))
  fi
done

# Optional: only needed to inspect a startup's Kubernetes cluster yourself.
# Bootstrap, deployment and landing pages work without it.
if command -v kubectl &>/dev/null; then
  echo -e "  ${GREEN}✓${NC} kubectl ($(kubectl version --client 2>/dev/null | head -1)) — optional"
else
  echo "  - kubectl — optional, only to inspect a full-stack startup's cluster (brew install kubectl)"
fi

# Optional: only projects in private network mode need it, and the startup CLI
# says so itself when one does.
if command -v tailscale &>/dev/null; then
  echo -e "  ${GREEN}✓${NC} tailscale ($(tailscale version 2>/dev/null | head -1)) — optional"
else
  echo "  - tailscale — optional, needed for startups in private network mode (brew install tailscale)"
fi

echo ""

if [ "$missing" -gt 0 ]; then
  echo -e "${RED}$missing required tool(s) missing. Please install them before continuing.${NC}"
  echo ""
  echo "Install hints:"
  echo "  startup:  uv tool install --python 3.14 'git+https://github.com/Deploy-your-Startup/cli.git@v0.1.52'"
  echo "  uv:       curl -LsSf https://astral.sh/uv/install.sh | sh"
  echo "  gh:       brew install gh"
  echo "  yq:       brew install yq"
  echo "  mise:     brew install mise"
  exit 1
fi

echo -e "${GREEN}All tools available.${NC}"
echo ""

# Read the registry before installing skills or cloning anything. Command
# substitution lets a parse error stop init instead of looking like no projects.
registry_startups="$("$script_dir/registry.sh" startups)" || exit 1
registry_tooling="$("$script_dir/registry.sh" tooling)" || exit 1
registry_deployed="$("$script_dir/registry.sh" deployed)" || exit 1

# --- Phase 2: Install CLI skill ---
# A first-time setup may have no coding agent yet; that is not an error.
has_agent=0
for agent_entry in '.claude:claude-code' '.codex:codex' '.config/opencode:opencode'; do
  if [ -d "$HOME/${agent_entry%%:*}" ]; then
    has_agent=1
  fi
done
if [ "$has_agent" -eq 1 ]; then
  echo "Installing the CLI's deploy-your-startup skill..."
  if ! startup skills install; then
    echo -e "${YELLOW}CLI skill installation failed. Resolve the error above and rerun startup skills install.${NC}"
  fi
else
  echo "  - No coding agent found. After installing one, run: startup skills install"
fi

# --- Phase 3: Clone projects ---
echo "Cloning projects from $projects_yaml..."
echo ""

cloned=0
skipped=0
failed=0

clone_repo() {
  local name="$1"
  local repo="$2"
  local target_dir="$3"

  if [ -d "$target_dir" ]; then
    echo -e "  ${YELLOW}⊘${NC} $name — already exists, skipping"
    skipped=$((skipped + 1))
  else
    echo -n "  ⟳ $name — cloning... "
    if git clone --quiet "$repo" "$target_dir"; then
      echo -e "${GREEN}done${NC}"
      cloned=$((cloned + 1))
    else
      echo -e "${RED}failed${NC}"
      failed=$((failed + 1))
    fi
  fi
}

# Parse projects section
echo "Startups:"
while IFS=$'\t' read -r name repo _deployed _ctx; do
  [ -n "$name" ] || continue
  clone_repo "$name" "$repo" "$root_dir/projects/startups/$name"
done <<< "$registry_startups"

echo ""
echo "Tooling:"
while IFS=$'\t' read -r name repo; do
  [ -n "$name" ] || continue
  clone_repo "$name" "$repo" "$root_dir/projects/tooling/$name"
done <<< "$registry_tooling"

# --- Summary ---
echo ""
echo "=== Summary ==="
echo -e "  ${GREEN}Cloned:${NC}  $cloned"
echo -e "  ${YELLOW}Skipped:${NC} $skipped"
if [ "$failed" -gt 0 ]; then
  echo -e "  ${RED}Failed:${NC}  $failed"
fi
echo ""
# Fail before secret setup when repositories could not be cloned.
if [ "$failed" -gt 0 ]; then
  echo "Setup incomplete: fix the clone errors and rerun scripts/init.sh." >&2
  exit 1
fi

# --- Phase 4: Vault passwords ---
# Only deployed projects have vault passwords; a new Factory has none yet.
vault_missing=0
vault_present=0

check_vault_password() {
  local name="$1"
  local service
  service="$(printf 'VAULT_PASSWORD_%s' "$name" | tr '[:lower:]-' '[:upper:]_')"

  if security find-generic-password -a "$USER" -s "$service" >/dev/null 2>&1; then
    echo -e "  ${GREEN}✓${NC} $name"
    vault_present=$((vault_present + 1))
  else
    echo -e "  ${RED}✗${NC} $name — no vault password in Keychain"
    vault_missing=$((vault_missing + 1))
  fi
}

if [ -n "$registry_deployed" ]; then
  echo "Checking vault passwords for deployed projects..."
  echo ""
  while IFS= read -r name; do
    [ -n "$name" ] || continue
    check_vault_password "$name"
  done <<< "$registry_deployed"

  echo ""
  if [ "$vault_missing" -gt 0 ]; then
    echo -e "${YELLOW}$vault_missing deployed project(s) missing vault password.${NC}"
    echo ""
    if has_tty; then
      "$script_dir/secrets.sh" store-all
    else
      echo "  Secrets are entered only in an interactive terminal. Run there:"
      echo "    scripts/secrets.sh store-all"
    fi
  else
    echo -e "${GREEN}All vault passwords present.${NC}"
  fi
  echo ""
fi

# --- Phase 4b: Cluster access (optional) ---
# Connects each deployed startup's kubectl_context over an SSH tunnel so its
# pods are visible. Only useful with kubectl; nothing else depends on it.
connect_cmds=()
connect_hints=()
connect_done=()

# The master comes from the startup's cluster.yml, else from an existing
# context that still points at the server directly.
cluster_master() {
  local name="$1" context="$2" deployment="$root_dir/projects/startups/$1/deployment"
  local host="" cluster server
  if [ -f "$deployment/cluster.yml" ]; then
    host="$(yq '[.nodes[] | select(.role == "master") | .host][0] // ""' "$deployment/cluster.yml")"
  fi
  if [ -z "$host" ]; then
    cluster="$(kubectl config view -o jsonpath="{.contexts[?(@.name==\"$context\")].context.cluster}" 2>/dev/null || true)"
    server="$(kubectl config view -o jsonpath="{.clusters[?(@.name==\"$cluster\")].cluster.server}" 2>/dev/null || true)"
    host="$(printf '%s' "$server" | sed -E 's#^https?://##; s#:[0-9]+$##')"
  fi
  printf '%s' "$host"
}

context_tunneled() {
  local cluster server
  cluster="$(kubectl config view -o jsonpath="{.contexts[?(@.name==\"$1\")].context.cluster}" 2>/dev/null || true)"
  [ -n "$cluster" ] || return 1
  server="$(kubectl config view -o jsonpath="{.clusters[?(@.name==\"$cluster\")].cluster.server}" 2>/dev/null || true)"
  [[ "$server" == https://127.0.0.1:* ]]
}

if command -v kubectl &>/dev/null; then
  while IFS=$'\t' read -r name _repo deployed context; do
    [ "$deployed" = "true" ] && [ -n "$context" ] || continue
    if context_tunneled "$context"; then
      connect_done+=("$context")
      continue
    fi
    host="$(cluster_master "$name" "$context")"
    if [ -z "$host" ] || [ "$host" = "127.0.0.1" ]; then
      connect_hints+=("  $context: cd projects/startups/$name/deployment && startup ansible kubeconfig --environment production --context-name $context")
      continue
    fi
    namespace=""
    if [ -f "$root_dir/projects/startups/$name/deployment/group_vars/all.yml" ]; then
      namespace="$(yq '.k8s_namespace // ""' "$root_dir/projects/startups/$name/deployment/group_vars/all.yml")"
    fi
    connect_cmds+=("startup cluster connect --context $context --host $host${namespace:+ --namespace $namespace}")
  done <<< "$registry_startups"

  if [ "${#connect_cmds[@]}" -gt 0 ] || [ "${#connect_hints[@]}" -gt 0 ] || [ "${#connect_done[@]}" -gt 0 ]; then
    echo "Cluster access (optional, needs SSH access to each master):"
    for context in "${connect_done[@]+"${connect_done[@]}"}"; do
      echo -e "  ${GREEN}✓${NC} $context — connected over SSH"
    done
    proceed=n
    if [ "${#connect_cmds[@]}" -gt 0 ] && has_tty; then
      printf '  Connect %d cluster context(s) over SSH now? [Y/n] ' "${#connect_cmds[@]}"
      read -r proceed </dev/tty
      proceed="${proceed:-y}"
    fi
    for cmd in "${connect_cmds[@]+"${connect_cmds[@]}"}"; do
      if [ "$proceed" = y ] || [ "$proceed" = Y ]; then
        # shellcheck disable=SC2086 # registry values are single words
        $cmd || echo -e "  ${YELLOW}⊘${NC} failed: $cmd"
      else
        echo "  $cmd"
      fi
    done
    for hint in "${connect_hints[@]+"${connect_hints[@]}"}"; do
      echo "$hint"
    done
    echo ""
  fi
fi


echo "Done! Projects are in $root_dir/projects/"
