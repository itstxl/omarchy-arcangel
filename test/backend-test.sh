#!/bin/bash
set -euo pipefail

cli=$(realpath "$(dirname "$0")/../bin/omarchy-arcangel")
fixture=$(mktemp -d)
trap 'rm -rf -- "$fixture"' EXIT
export HOME=$fixture/home XDG_CONFIG_HOME=$fixture/config XDG_STATE_HOME=$fixture/state XDG_DATA_HOME=$fixture/data
export ARCANGEL_SYSFS=$fixture/sys PATH=$fixture/bin:$PATH
export calls=$fixture/calls setup_output=$fixture/setup-output
project=$HOME/.local/src/arcangel
export project
conf=$XDG_CONFIG_HOME/arcangel/arcangel.env
unit=$XDG_CONFIG_HOME/systemd/user/arcangel.service
mkdir -p "$fixture/bin" "$project" "$(dirname "$conf")" "$(dirname "$unit")" "$fixture/models"
touch "$calls"
printf 'b580\tbmg_g21\t12\tQ2\t4\t98304\ttested\t8086:e20b\tArc B580\tQ4\t4\t98304\t0-5\ttested\n' >"$project/cards.tsv"

cat >"$fixture/bin/curl" <<'SH'
#!/bin/bash
exit 1
SH
cat >"$fixture/bin/systemctl" <<'SH'
#!/bin/bash
case $2 in
  show)
    case $4 in
      ActiveState) echo "${active:-inactive}" ;;
      *) echo 0 ;;
    esac
    ;;
  stop | restart)
    printf '%s %s\n' "$2" "$(sed -n 's/^MODEL=//p' "$project/.env" 2>/dev/null)" >>"$calls"
    ;;
  *) exit 1 ;;
esac
SH

inkling=Inkling-2-Mini-UD-Q2_K_XL.gguf
qwen=Qwen4-35B-A3B-UD-Q4_K_XL-00001-of-00002.gguf
shard=Qwen4-35B-A3B-UD-Q4_K_XL-00002-of-00002.gguf
touch "$fixture/models/"{"$inkling","$qwen","$shard"}

# The launcher is asynchronous. Its marker tells the test when the terminal command finishes.
cat >"$fixture/bin/omarchy-launch-tui" <<'SH'
#!/bin/bash
shift
printf '%s\n\n' "${answer:-no}" | "$@" >"$setup_output" 2>&1
echo "$?" >"$setup_output.done"
SH
cat >"$project/install.sh" <<'SH'
#!/bin/bash
printf 'existing %s\n' "$*" >>"$calls"
SH
cat >"$fixture/bin/git" <<'SH'
#!/bin/bash
set -eu
if [[ $1 == -c && $2 == core.hooksPath=/dev/null && $3 == clone && $4 == --no-checkout ]]; then
  [[ $5 == https://github.com/itstxl/arcangel && $6 != "$project" ]]
  cat >"$6/install.sh" <<'INSTALL'
#!/bin/bash
printf 'pinned %s\n' "$*" >>"$calls"
INSTALL
  chmod +x "$6/install.sh"
elif [[ $3 == -c && $4 == core.hooksPath=/dev/null && $5 == checkout && $6 == --detach ]]; then
  [[ $7 =~ ^[0-9a-f]{40}$ ]]
  echo "$7" >"$2/pin"
elif [[ $3 == rev-parse && $4 == HEAD ]]; then
  if [[ ${wrong_revision:-} ]]; then echo wrong; else cat "$2/pin"; fi
elif [[ $3 == status && $4 == --porcelain ]]; then
  :
else
  exit 1
fi
SH
chmod +x "$fixture/bin/"* "$project/install.sh"

setup() {
  rm -f "$setup_output.done"
  "$cli" setup "$@"
  for ((i=0; i<100; i++)); do
    [[ ! -s $setup_output.done ]] || return 0
    sleep 0.02
  done
  echo "setup terminal did not finish" >&2
  return 1
}

# The legacy path can supply recipe metadata, but default setup never runs its installer.
setup vram b580
grep -qx 'pinned --setup vram --card b580' "$calls"
wrong_revision=1 setup vram
grep -q 'checkout did not match' "$setup_output"
[[ $(wc -l <"$calls") == 1 ]]
setup --use-checkout vram
grep -Fq "$project" "$setup_output"
[[ $(wc -l <"$calls") == 1 ]]
answer=yes setup --use-checkout vram
grep -qx 'existing --setup vram' "$calls"

# Native: save both recipes, swap while stopped, then swap back while running.
for model in "$inkling" "$qwen"; do
  printf 'ARCANGEL_MODEL=%s\n' "$fixture/models/$model" >"$conf"
  "$cli" snapshot >/dev/null
done
: >"$calls"
"$cli" switch inkling
grep -Fxq "ARCANGEL_MODEL=$fixture/models/$inkling" "$conf"
[[ ! -s $calls ]]
active=active "$cli" switch qwen4
grep -Fxq "ARCANGEL_MODEL=$fixture/models/$qwen" "$conf"
grep -q '^restart ' "$calls"

# Docker uses only the actual service project's recipes and keeps unrelated Compose settings.
printf 'ExecStart=/usr/bin/env docker compose --project-directory %s up --no-build\n' "$project" >"$unit"
for model in "$inkling" "$qwen"; do
  recipe=vram
  [[ $model != "$qwen" ]] || recipe=q4
  printf 'ARCANGEL_ROUTE=docker\nARCANGEL_CARD=b580\nARCANGEL_SETUP=%s\n' "$recipe" >"$conf"
  printf 'MODELS_DIR=%s\nMODEL=%s\nN_CTX=98304\nHOST=127.0.0.1\n' "$fixture/models" "$model" >"$project/.env"
  "$cli" snapshot >/dev/null
done
: >"$calls"
active=active "$cli" switch inkling
[[ $(cat "$calls") == "$(printf 'stop %s\nrestart %s' "$qwen" "$inkling")" ]]
grep -Fxq 'HOST=127.0.0.1' "$project/.env"
grep -Fxq 'ARCANGEL_ROUTE=docker' "$conf"
rm "$fixture/models/$shard"
"$cli" snapshot | jq -e '.dockerManaged and .installed.family == "inkling" and .installed.setup == "vram" and (.saved.qwen4.present | not)' >/dev/null
if "$cli" switch qwen4 2>"$fixture/switch-error"; then
  echo "switched to a model with missing weights" >&2
  exit 1
fi
grep -q 'model files are missing' "$fixture/switch-error"
grep -Fxq "MODEL=$inkling" "$project/.env"
echo "backend-test: ok"
