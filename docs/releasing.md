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
   `stride-application-openapi` and `stride-application-security`, with sources, Javadoc and GPG signatures. The
   `Release` workflow signs them with the release signing subkey, uploads them and lets the Portal publish them.
   Never published: the root aggregator `stride-application-project` (its deploy is skipped) and
   `stride-application-sample` (it sets `skipPublishing` and `maven.deploy.skip`).
2. **The GitHub release** for the tag `v<version>`, for example `v0.1.1`, with the version's section of
   `CHANGELOG.md` as its notes. The `Release` workflow publishes it once the version is on Central.

The tag is the version with a `v`. The releases before 0.1.0 keep their tags without one (`0.0.1` to `0.0.23`).

## Before a release

- `master` is green: CI (build and tests on JDK 25) and the SonarCloud analysis.
- `CHANGELOG.md` has a section `## <version>`, which becomes the GitHub release's notes. Write it for the people who
  use the library: a sentence on what the release brings, the highlights and why they matter, what to do when
  upgrading from the last version, and the main fixes in a line each. Leave out internals; the commits and the docs
  hold the detail.
- The organization secrets the `Release` workflow uses reach this repository: `GPG_SIGNING_KEY` and `GPG_PASSPHRASE`
  (a signing subkey of the owner's key, whose public key with the subkey and the owner's user ID, the email verified
  there, is on `keys.openpgp.org`), `CENTRAL_TOKEN_USER` and `CENTRAL_TOKEN_PASSWORD` (the Central Portal token). A
  dry run checks them without uploading: `gh workflow run release.yml --ref master -f version=<version> -f
  dry_run=true`.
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
pushes both commits and the tag to `master` (a protected `master` needs a bypass for the owner). The tag push
runs CI on the tag. `release:clean` removes the files it leaves (`release.properties`, `pom.xml.releaseBackup`).

### 2. Maven Central and the GitHub release

```sh
gh workflow run release.yml -f version="${version:?}"
gh run watch
```

The `Release` workflow (`.github/workflows/release.yml`):

1. checks out the tag `v$version` and builds it on JDK 25 with the profiles `central` and `sign`: every artifact
   is signed with the release signing subkey, and the bundle (100 files) is uploaded to the Central Portal,
   which validates and publishes it (`autoPublish`); the job waits until it is published, at most two hours.
   Publishing is final: a version on Central can never be changed or removed. A version already on Central is not
   uploaded again;
2. waits until `$version` is on `repo1.maven.org` (the sync takes minutes, at most about half an hour);
3. publishes the GitHub release `v$version` with the section `## $version` of `CHANGELOG.md` as its notes.

The build is reproducible (`project.build.outputTimestamp`): the jars are the bytes a rebuild of the tag on JDK
25 gives.

Then set the version in the README's install section to the new release.

## If something goes wrong

- **`release:prepare` fails before it pushes**: `./mvnw release:rollback`, fix, and prepare again.
- **The upload fails, or the Portal rejects the deployment**: never just run it again; every upload may count
  against the monthly file count. First look in the Portal under Deployments: is there a deployment for the version,
  and in what state? Find the cause and fix it, drop a failed deployment, then run the workflow again. A `401` means
  the Portal token in `CENTRAL_TOKEN_USER` and `CENTRAL_TOKEN_PASSWORD` was not sent or is no longer valid; a
  signature Central rejects, that `keys.openpgp.org` does not serve the subkey (or the owner's user ID).
- **The Maven Central job times out** (the Portal had not published the deployment within two hours): never run it
  again before looking in the Portal under Deployments. A deployment still publishing finishes by itself; once the
  version is on Central, a rerun skips the upload and goes on to the GitHub release.
- **A tag was pushed but nothing is published**: fix forward, or delete the tag and revert the release commits, only
  while nothing for the version is on Central.
- **The GitHub release fails**: fix the cause and run the workflow again; it skips Central once the version is
  there, and updates a release it created already. It reads the CHANGELOG from the tag, so if the tag has no section
  for the version, create the release by hand: `gh release create v<version> --verify-tag` with the notes.
