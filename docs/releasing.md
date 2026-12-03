# Releasing

Releases are made **only by the owner, or on his explicit word**, and go only to Maven Central. A SNAPSHOT never goes
to Central: the Portal limits monthly publishing, and the `central` profile refuses a SNAPSHOT version or a SNAPSHOT
dependency.

SNAPSHOTs go only to Descoped's AWS CodeArtifact repository, read publicly at `https://maven.descoped.io/`, for
development across repositories. CI's `snapshot` job publishes them after a green build:

- a push to `master` publishes the current `X.Y.Z-SNAPSHOT`;
- a run by hand on another branch (`gh workflow run ci.yml --ref <branch>`) publishes `X.Y.Z-<branch>-SNAPSHOT`, so
  it never replaces `master`'s;
- a pull request or a tag publishes nothing.

The POMs have no `<distributionManagement>`, so `deploy` without a target fails, and a release version can never go
to maven.descoped.io. The job names the target on its command line (`-DaltSnapshotDeploymentRepository`, SNAPSHOTs
only). The publishing endpoint is in no file of this repository: CI assumes the role from the organization secret
`CODEARTIFACT_SNAPSHOTS_ROLE_ARN`, looks up the endpoint, and writes a `settings.xml` with the token bound to the
endpoint's origin; the account and the endpoint are masked in the log.

A release is these things, in this order:

1. **Maven Central**: the parent POM `stride-application-parent` and the jars of `stride-application-config`,
   `stride-application-api`, `stride-application-core`, `stride-application-junit-jupiter`,
   `stride-application-openapi` and `stride-application-security`, with sources, Javadoc and GPG signatures. Signed
   and uploaded from the owner's machine; CI never publishes to Central. Never published: the root aggregator
   `stride-application-project` (its deploy is skipped) and `stride-application-sample` (it sets `skipPublishing`
   and `maven.deploy.skip`).
2. **The GitHub release** for the tag `v<version>`, for example `v0.1.1`, with the version's section of
   `CHANGELOG.md` as its notes. The `Release` workflow publishes it once the version is on Central.

The tag is the version with a `v`. The releases before 0.1.0 keep their tags without one (`0.0.1` to `0.0.23`).

## Before a release

- `master` is green: CI (build and tests on JDK 25) and the SonarCloud analysis.
- `CHANGELOG.md` has a section `## <version>` with what changed for users, merged in a pull request.
- `~/.m2/settings.xml` has the server `central` with the Central Portal token and
  `<repositoryOrigins><repositoryOrigin>https://central.sonatype.com</repositoryOrigin></repositoryOrigins>`. Maven
  3.10 only sends a server's credentials to the hosts it knows for that id. The owner's `secrets` profile
  (`-P secrets`) loads the token.
- The Portal's Usage Center (Publishing Settings) has room this month: a release costs 7 of the namespace's
  releases and 100 of its files (each jar module: the jar, sources, Javadoc and POM, each with a signature, an
  MD5 and a SHA-1, 16 files; the `pom` module 4). Read the namespace's row under "Usage by Namespace": it has the
  namespace's raised limits, while the overview cards above it show the organisation's standard ones.
- GPG signs with its default key, and the key's public part is on a key server Central checks
  (`keys.openpgp.org` or `keyserver.ubuntu.com`).

## The steps

### 1. Prepare: version, tag

```sh
./mvnw release:prepare
```

It asks for the release version (`0.1.1`), the tag (`v0.1.1`) and the next development version.
It builds and tests, commits the release version, tags it, commits the next SNAPSHOT and pushes both commits and the
tag to `master` (a protected `master` needs a bypass for the owner). The tag push runs CI on the tag.
Then `./mvnw release:clean` removes the files it leaves (`release.properties`, `pom.xml.releaseBackup`).

Without prompts (from a Claude Code session, which cannot answer them):
`./mvnw -B release:prepare -DreleaseVersion=0.1.1 -DdevelopmentVersion=0.1.2-SNAPSHOT`.

### 2. Sign and upload to Central

```sh
java -version
clone=$(mktemp -d)/stride-application-project-v0.1.1
git clone --quiet --branch v0.1.1 . "$clone"
cd "$clone"
./mvnw -P central,sign,secrets deploy
cd - && rm -rf "$(dirname "$clone")"
```

A clone in a temporary directory (`mktemp -d`: `$TMPDIR` is unset on most Linux systems), never a git worktree: a
worktree is registered in this repository and shows up in IntelliJ.

Never `release:perform`: for its forked build it writes the settings, with the Portal token in plain text, to a
temporary `release-settings*.xml`. A deploy from a clone of the tag does
the same work and writes no settings file. `release:prepare` writes such a file too, but it runs without
`-P secrets`, so `~/.mavenrc` decrypts no token and the file holds only the unresolved `${env.…}` references.

Run it on JDK 25: the build is reproducible (`project.build.outputTimestamp`), and another JDK
writes another `Build-Jdk-Spec` into the jars, so they would no longer be the bytes a rebuild of the tag gives.

It builds the tag with the profiles `central` and `sign`: every artifact is signed with the GPG key (gpg-agent asks
for the passphrase), and the bundle is uploaded to the Central Portal. It is not published: the upload waits until the
Portal has validated it. The log ends with the deployment id and `has been validated`.

### 3. Publish on Central

In the Central Portal, under Deployments, check the deployment (100 files: for each jar module the jar,
sources, Javadoc and POM with their signatures and their MD5 and SHA-1 checksums, and the parent POM with its
signature and checksums; nothing else) and press Publish.
Publishing is final: a version on Central can never be changed or removed. It is on `repo1.maven.org` once it is
synced, usually within a minute, at most about half an hour.

### 4. Publish the GitHub release

```sh
gh workflow run release.yml -f version=0.1.1
gh run watch
```

It checks that the version is on Maven Central (and stops if it is not yet: run it again later), takes the section
`## 0.1.1` of `CHANGELOG.md` at the tag as the notes, and publishes the release `v0.1.1`.

Then set the version in the README's install section to the new release, in a pull request.

## If something goes wrong

- **`release:prepare` fails before it pushes**: `./mvnw release:rollback`, fix, and prepare again.
- **The deploy fails, or the Portal rejects the deployment**: never just run it again; every upload may count
  against the monthly file count. First look in the Portal under Deployments: is there a deployment for the version,
  and in what state? Find the cause and fix it. Drop a failed deployment, then run step 2 once more; the tag was
  tested by `release:prepare`, so it can skip the tests (`-DskipTests`). A deployment that is only validated is
  published or dropped, never uploaded again.
- **The upload fails with `401`**: the token was not sent. Check the `central` server and its `repositoryOrigins` in
  `settings.xml`, that the run had `-P secrets`, and that the token is still valid.
- **A tag was pushed but nothing is published**: fix forward, or delete the tag and revert the release commits, only
  while nothing for the version is on Central.
- **The `Release` workflow fails**: fix the cause and run it again; a rerun updates the release it created. If the tag
  has no section for the version, make the release by hand: `gh release create v<version> --verify-tag` with the notes.
