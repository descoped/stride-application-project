# Releasing

Releases are made **only by the owner, or on his explicit word**, and go only to Maven Central. A SNAPSHOT never goes
to Central: the Portal limits monthly publishing, and the `central` profile refuses a SNAPSHOT version or a SNAPSHOT
dependency.

Everything is published from `master` only. SNAPSHOTs go only to Descoped's AWS CodeArtifact repository, read
publicly at `https://maven.descoped.io/`, for development across repositories. CI's `snapshot` job publishes them
after a green build on `master`:

- a push to `master` publishes the current `X.Y.Z-SNAPSHOT`, and so does a run by hand on `master`
  (`gh workflow run ci.yml --ref master`, after a release, whose commits start no CI);
- another branch, a pull request or a tag publishes nothing.

The POMs have no `<distributionManagement>`, so `deploy` without a target fails, and a release version can never go
to maven.descoped.io. The job names the target on its command line (`-DaltSnapshotDeploymentRepository`, SNAPSHOTs
only). The publishing endpoint is in no file of this repository: CI assumes the role from the organization secret
`CODEARTIFACT_SNAPSHOTS_ROLE_ARN`, looks up the endpoint, and writes a `settings.xml` with the token bound to the
endpoint's origin; the account and the endpoint are masked in the log.

A release is these things, in this order:

1. **Maven Central**: the parent POM `stride-application-parent` and the jars of `stride-application-config`,
   `stride-application-api`, `stride-application-core`, `stride-application-junit-jupiter`,
   `stride-application-openapi` and `stride-application-security`, with sources, Javadoc and GPG signatures. The
   `Release` workflow signs them with the release signing subkey, uploads them and lets the Portal publish them.
   Never published: the root aggregator `stride-application-project` (its deploy is skipped) and
   `stride-application-sample` (it sets `skipPublishing` and `maven.deploy.skip`).
2. **The GitHub release** for the tag `v<version>`, for example `v0.1.1`, with the version's section of
   `CHANGELOG.md` as its notes. A second run of the `Release` workflow (step `github-release`) publishes it once the
   version is on Central.

The tag is the version with a `v`. The releases before 0.1.0 keep their tags without one (`0.0.1` to `0.0.23`).

## Before a release

- `master` is green: CI (build and tests on JDK 25) and the SonarCloud analysis. The release runs no tests
  after `release:prepare`.
- `CHANGELOG.md` has a section `## <version>`, which becomes the GitHub release's notes. Write it for the people who
  use the library: a sentence on what the release brings, the highlights and why they matter, what to do when
  upgrading from the last version, and the main fixes in a line each. Leave out internals; the commits and the docs
  hold the detail.
- The organization secrets the `Release` workflow uses reach this repository: `GPG_SIGNING_KEY` and `GPG_PASSPHRASE`
  (a signing subkey of the owner's key, whose public key with the subkey and the owner's user ID, the email verified
  there, is on `keys.openpgp.org`), `CENTRAL_TOKEN_USER` and `CENTRAL_TOKEN_PASSWORD` (the Central Portal token).
  Every run of the workflow, dry or not, refuses any ref but `master`; the `central` step stops before signing if
  the tag is not in `master`'s history or has no CHANGELOG section for the version (a dry run only warns about the
  section). A dry run checks the secrets, the bundle and the signature without uploading:
  `gh workflow run release.yml --ref master -f version=<version> -f dry_run=true`.
- The Portal's Usage Center (Publishing Settings) has room this month: a release costs 7 of the namespace's
  releases and 100 of its files (each jar module: the jar, sources, Javadoc and POM, each with a signature, an
  MD5 and a SHA-1, 16 files; each `pom` module 4). Read the namespace's row under "Usage by Namespace": it has the
  namespace's raised limits, while the overview cards above it show the organisation's standard ones.

## The steps

Set the versions first, for this release; the commands stop on an unset variable instead of passing an empty one:

```sh
version=0.1.1          # the release
next=0.1.2-SNAPSHOT    # the development version after it
```

### 1. Prepare: version, tag

```sh
./mvnw -B release:prepare -DreleaseVersion="${version:?}" -DdevelopmentVersion="${next:?}"
./mvnw release:clean
```

It builds and tests on JDK 25, commits the release version, tags it `v$version`, commits the next SNAPSHOT and
pushes both commits and the tag to `master` (a protected `master` needs a bypass for the owner). This is the
release's only test run: its commits carry `[skip ci]`, and CI doesn't run on tags. The next SNAPSHOT goes to
maven.descoped.io with a run of CI by hand once the release is done (see below). `release:clean` removes the files
it leaves (`release.properties`, `pom.xml.releaseBackup`).

### 2. Maven Central

```sh
gh workflow run release.yml -f version="${version:?}"
gh run watch
```

The `Release` workflow (`.github/workflows/release.yml`) checks out the tag `v$version` and builds it once on JDK 25
with the profiles `central` and `sign`, without tests and without an upload: every artifact is signed with the release
signing subkey. It then checks the bundle with `.github/scripts/check-central-bundle.sh`: the seven published modules
at `$version` and nothing else, 100 files, every one signed, and one signature against the owner's public key. It
uploads that very file with the Portal's publisher API (`publishingType=AUTOMATIC`); Maven never gets the Portal
token. The job waits until the Portal has validated the bundle, a few minutes, so a rejected bundle fails the run. The
Portal then publishes it by itself, in 10 to 60 minutes, with no runner waiting. Publishing is final: a version on
Central can never be changed or removed. A version already on Central is not uploaded again.

### 3. The GitHub release

Once the version is on Maven Central:

```sh
curl -sfI "https://repo1.maven.org/maven2/io/descoped/stride/application/stride-application-core/${version:?}/stride-application-core-${version:?}.pom"
gh workflow run release.yml -f version="${version:?}" -f step=github-release
```

The step `github-release` checks that `$version` is on `repo1.maven.org` and fails at once if not (run it again
later), then publishes the GitHub release `v$version` with the section `## $version` of `CHANGELOG.md` as its notes.

The build is reproducible (`project.build.outputTimestamp`): the jars are the bytes a rebuild of the tag on JDK
25 gives.

Then set the version in the README's install section, and the released version and the stack's versions on the site
(`site/content/landing/home.md`, `docs/getting-started.md`, the Maven snippets in `docs/modules/` and `docs/guides/`),
to the new release, and publish the next SNAPSHOT: neither the release's commits nor a pull request that changes only
Markdown start CI on `master`.

```sh
gh workflow run ci.yml --ref master
```

## If something goes wrong

- **`release:prepare` fails before it pushes**: `./mvnw release:rollback`, fix, and prepare again.
- **The bundle check fails** (before anything is uploaded): the bundle holds a module, a file or a version it should
  not, or lacks one. Fix the build. The list of published modules in `.github/scripts/check-central-bundle.sh` is
  changed only on the owner's word: each module costs a release and 16 files of the monthly budget.
- **The upload fails, or the Portal rejects the deployment**: never just run it again; every upload may count
  against the monthly file count. First look in the Portal under Deployments: is there a deployment for the version,
  and in what state? Find the cause and fix it, drop a failed deployment, then run the workflow again. A `401` means
  the Portal token in `CENTRAL_TOKEN_USER` and `CENTRAL_TOKEN_PASSWORD` was not sent or is no longer valid; a
  signature Central rejects, that `keys.openpgp.org` does not serve the subkey (or the owner's user ID).
- **The version is not on Central an hour after the step `central`**: never run that step again before looking in
  the Portal under Deployments. A deployment still publishing finishes by itself; a second upload would count against
  the monthly file count. Once the version is on Central, the step `central` skips the upload.
- **A tag was pushed but nothing is published**: fix forward, or delete the tag and revert the release commits, only
  while nothing for the version is on Central.
- **The GitHub release fails**: fix the cause and run the step `github-release` again; it updates a release it
  created already. It reads the CHANGELOG from the tag, so if the tag has no section
  for the version, create the release by hand: `gh release create v<version> --verify-tag` with the notes.
