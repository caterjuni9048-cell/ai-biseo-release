#!/bin/bash
# 비공개 코드 가져오기(열쇠는 이 단계에만 있음)
set -euo pipefail
[[ "$REF" =~ ^[A-Za-z0-9._/-]+$ && "$REF" != -* ]] || { echo "::error::가지 이름이 이상함"; exit 1; }
if [ "$PUBLISH" = true ] && { [ "$REF" != main ] || [ "$KIND" != apk ] || [ "$GITHUB_REF" != refs/heads/main ]; }; then
  echo "::error::공개는 main + apk일 때만 됨"; exit 1
fi
[ -n "$SOURCE_READ_TOKEN" ] || { echo "::error::SOURCE_READ_TOKEN(비공개 코드 읽기 열쇠)이 등록되지 않음"; exit 1; }
auth=$(printf 'x-access-token:%s' "$SOURCE_READ_TOKEN" | base64 -w0); echo "::add-mask::$auth"
mkdir -p "$RUNNER_TEMP/out"
if ! git -c http.extraHeader="Authorization: Basic $auth" clone -q --depth 1 --branch "$REF" \
     https://github.com/caterjuni9048-cell/ai-biseo.git "$RUNNER_TEMP/src" 2>"$RUNNER_TEMP/out/clone.log"; then
  echo "::error::비공개 코드를 못 가져옴(열쇠 만료·권한 또는 가지 이름 확인)"; exit 1
fi
git -C "$RUNNER_TEMP/src" rev-parse HEAD > "$RUNNER_TEMP/out/commit.txt"
rm -rf "$RUNNER_TEMP/src/.git"
echo "가져옴"
