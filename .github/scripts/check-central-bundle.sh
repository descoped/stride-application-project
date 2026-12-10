#!/usr/bin/env bash
# Checks the bundle that a release uploads to Maven Central, before it is uploaded (.github/workflows/release.yml, and
# RELEASING.md). The bundle must hold the published modules at the version and nothing else: each jar module its jar,
# POM, sources and Javadoc, each pom module its POM, each file with its MD5 and SHA-1 and, when the bundle is signed,
# its signature (16 files a jar module, 4 a pom module: 100 files signed). Every file is counted against Central's
# monthly budget of the Descoped namespace, and a version on Central can never be removed, so a module or a file more
# stops the release here.
#
#   .github/scripts/check-central-bundle.sh stride-application-parent/target/central-publishing/central-bundle.zip 0.1.2 [signed]
#
# With `signed`, as the release workflow calls it, a bundle without the signatures is refused too.
set -euo pipefail

bundle="$1"
version="$2"
required="${3:-}"

# The published modules (RELEASING.md); the root aggregator and the sample are never published. A change here is a
# change of what a release costs, the owner's decision.
jars=(stride-application-config stride-application-api stride-application-core stride-application-junit-jupiter
  stride-application-openapi stride-application-security)
poms=(stride-application-parent)

listing="$(unzip -Z1 "$bundle" | command grep -v '/$' | sort)"
signed=false
command grep -q '\.asc$' <<< "$listing" && signed=true
if [[ "$required" = signed ]] && [[ "$signed" != true ]]; then
  echo "::error::The bundle is not signed"
  exit 1
fi

expected="$(
  for artifact in "${jars[@]}"; do
    for file in "$artifact-$version.jar" "$artifact-$version.pom" "$artifact-$version-sources.jar" \
        "$artifact-$version-javadoc.jar"; do
      echo "io/descoped/stride/application/$artifact/$version/$file"
    done
  done
  for artifact in "${poms[@]}"; do
    echo "io/descoped/stride/application/$artifact/$version/$artifact-$version.pom"
  done
)"
expected="$(
  while read -r file; do
    echo "$file"; echo "$file.md5"; echo "$file.sha1"
    if [[ "$signed" = true ]]; then
      echo "$file.asc"
    fi
  done <<< "$expected" | sort
)"

if [[ "$listing" != "$expected" ]]; then
  echo "::error::The bundle does not hold the published modules at $version and nothing else:"
  diff <(echo "$expected") <(echo "$listing") || true
  exit 1
fi

files="$(wc -l <<< "$listing" | tr -d ' ')"
echo "The bundle holds $((${#jars[@]} + ${#poms[@]})) modules (${#jars[@]} jar, ${#poms[@]} pom) in $files files,$([[ "$signed" = true ]] || echo ' not') signed"
