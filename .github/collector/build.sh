#!/bin/bash
# 시험 + 앱 만들기. 출력은 공개 기록에 찍지 않고 out/build.log로
set -euo pipefail
v=8.14.3
curl -fsSL --retry 3 -o "$RUNNER_TEMP/gradle.zip" "https://services.gradle.org/distributions/gradle-$v-bin.zip"
echo "bd71102213493060956ec229d946beee57158dbd89d0e62b91bca0fa2c5f3531  $RUNNER_TEMP/gradle.zip" | sha256sum -c --quiet
unzip -q "$RUNNER_TEMP/gradle.zip" -d "$RUNNER_TEMP"
export JAVA_HOME="$JAVA_HOME_17_X64"
case "$KIND" in
  apk)   args=(testReleaseUnitTest assembleRelease) ;;
  kakao) args=(-PtestAbi=x86_64 -PfakeKakao=1 testReleaseUnitTest assembleDebug) ;;
  *)     args=(-PtestAbi=x86_64 testReleaseUnitTest assembleDebug assembleDebugAndroidTest) ;;
esac
cd "$RUNNER_TEMP/src/collector"
if "$RUNNER_TEMP/gradle-$v/bin/gradle" --no-daemon "${args[@]}" > "$RUNNER_TEMP/out/build.log" 2>&1; then
  echo "시험 통과, 앱 만듦"
else
  echo "::error::시험 또는 만들기 실패. 자세한 내용은 잠긴 기록에 있음"; exit 1
fi
