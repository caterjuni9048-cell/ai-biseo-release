#!/bin/bash
# 출력을 잠가서 남기고 비공개 코드를 지움(실패해도 실행)
set -euo pipefail
trap 'rm -rf "$RUNNER_TEMP/src" "$RUNNER_TEMP/out"' EXIT
[ -d "$RUNNER_TEMP/out" ] || exit 0
echo "LOG_BEGIN"
tar cz -C "$RUNNER_TEMP" out | openssl cms -encrypt -binary -stream -aes256 -outform DER .github/collector/log-cert.pem | base64 -w 3000
echo "LOG_END"
