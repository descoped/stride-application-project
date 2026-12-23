# Changelog

What changes for an application built on Stride. Changes that only concern Stride's own build are left out.

## 0.1.2 (2026-12-23)

A maintenance release: security fixes in Jackson, Jetty fixes for HTTP/2, and a stricter token check in
`stride-application-security`. No API changes; upgrading is a version bump.

### Upgrading from 0.1.1

- **Jackson 2.23.1** (was 2.23.0). Fixes four CVEs in `jackson-core` and `jackson-databind`. One of them lets
  crafted JSON cost far more CPU when parsed with a default `ObjectMapper`, which is what Stride uses to read JSON
  request bodies. The other three are in polymorphic typing. It brings no new jars.
- **Jetty 12.1.16** (was 12.1.15). HTTP/2 fixes: a recycled stream could close the output of the next request,
  closed tunnel streams stayed registered with the session, and a stream idle timeout answered a request still
  waiting for a thread with 500 instead of 503. It brings no new jars.
- **nimbus-jose-jwt 10.11.1** (was 10.11), in `stride-application-security`. A token whose required claim (`iss`,
  `sub`, `aud`, `exp`, `iat`, and with the RFC 9068 profile also `client_id` and `jti`) is JSON `null` is now
  rejected with 401; before, a `null` value counted as present. Reading the issuer's metadata and keys now checks
  the HTTP status before the body.
- **jakarta.xml.bind-api 4.0.6** (was 4.0.5), which core brings through Jersey.

## 0.1.1 (2026-12-03)

A small release: dynamic-configuration 3.2.0 underneath, and SNAPSHOTs of Stride for trying changes before they are
released.

### Highlights

- **SNAPSHOTs are published** to `https://maven.descoped.io/`: `0.1.1-SNAPSHOT` from `master`, after every green
  build. They were not published before. See
  [SNAPSHOTs](https://github.com/descoped/stride-application-project/blob/master/README.md#snapshots) in the README.

### Upgrading from 0.1.0

- **dynamic-configuration 3.2.0** (was 3.0.1). Stride's own configuration reads the same as before. An application
  that also uses dynamic-configuration's API directly gets its changes: `null` means "not there" instead of
  throwing, `getList` reads `\,` as a comma inside an item, and YAML and JSON files can be read once
  `org.snakeyaml:snakeyaml-engine` is added. Stride's own sources are still properties files only
  (`application.properties` and the override files): a YAML or JSON file is read only when the application adds
  it through `configuration(...)`. See its
  [3.1.0](https://github.com/descoped/dynamic-configuration/releases/tag/v3.1.0) and
  [3.2.0](https://github.com/descoped/dynamic-configuration/releases/tag/v3.2.0) release notes. It brings no
  new jars.
- **nimbus-jose-jwt 10.11** (was 10.10), in `stride-application-security`. It adds a module descriptor for Java 23
  and newer and accepts EC keys with curve names it does not support; token verification is unchanged. It brings
  no new jars.
- **The parent POM declares `https://maven.descoped.io/`** as a repository, for SNAPSHOTs only (releases are
  disabled there). Your build inherits it through Stride's POMs; it is never asked for a release, and Stride's
  releases depend on no SNAPSHOT.

## 0.1.0 (2026-11-18)

The last release was 0.0.23, in February 2023. After it Stride was published only as `0.0.24-SNAPSHOT`, which is
now left as it is: the changes below are breaking, so the version is `0.1.0`.
This section is written for an application that built on those snapshots: Java 17, Jetty 11, Jersey 3.1.

### Before you upgrade

Most applications are affected by these.

- **Java 25 or newer is required.** It was 17.
- **Core no longer brings a logging backend.** Add the one you use, for example Logback or `slf4j-simple`. Core
  needs only `slf4j-api`.
- **The test library no longer brings `slf4j-simple`.** A project whose tests relied on it for log output adds
  an SLF4J backend at test scope. A project that tests with Logback or another backend no longer needs to
  exclude it.
- **Stride no longer brings `jackson-dataformat-yaml` and `snakeyaml`.** Stride reads properties files and never
  used them. An application that uses Jackson's YAML support declares it. `stride-application-openapi` still
  brings both, through Swagger.
- **Core no longer brings WebSocket, Dropwizard Metrics, JAXB or Swagger.** Declare the ones you use. Swagger is
  in the new optional module `stride-application-openapi`.
- **Authentication is in its own module.** An application that sets `security.*` must add
  `stride-application-security`.
- **The test library is `stride-application-junit-jupiter`.** It was `stride-application-junit5`.
- **Jetty 12.1 (EE11), Jersey 4 and HK2 4** replace Jetty 11, Jersey 3.1 and HK2 3. Code that uses their APIs
  directly, or the Servlet API, must build against Servlet 6.1 and JAX-RS 4.0.

### Platform

| | Before | Now |
|---|---|---|
| Java | 17 | 25 |
| Jetty | 11.0 | 12.1 (EE11) |
| Jersey | 3.1 | 4.0 |
| HK2 | 3.0 | 4.0 |
| Servlet API | 5.0 | 6.1 |
| Jackson | 2.15 | 2.23 |
| JUnit | 5.9 | 6.1 |

- Every request is handled on a new virtual thread, named `stride-http-N`. Run level services start on virtual
  threads named `stride-runlevel-N`.
- `services.jetty.server.config.minThreads` and `maxThreads` no longer limit the number of concurrent requests.
  Nothing does by default. An application that needs a ceiling adds a filter with a low order.
- `services.hk2.threadcount` bounds how many services of one run level start at the same time.
- Requests that are running when the server stops get time to finish. New key
  `services.jetty.server.config.stopTimeout`, default `PT30S`.
- A burst of new connections is no longer reset. New key `services.jetty.server.config.acceptQueueSize`, default
  `1024`: how many connections may wait to be accepted. It was the Java default of 50.

### Modules

- `stride-application-openapi` is new and optional. It serves the OpenAPI document at `/openapi.json` and
  `/openapi.yaml`. It adds a server entry only when `application.url` is set, and declares the bearer scheme only
  when a filter named `security` is in force.
  It describes the resources registered with Stride, as classes or instances. A JAX-RS class that is only on the
  class path is not described. An operation annotated `@SecurityRequirement(name = "none")` is described as
  needing no token.
- `stride-application-security` is new and optional. It holds bearer authentication and Nimbus JOSE+JWT. Core no
  longer depends on Nimbus JOSE+JWT or `java.net.http`.
- **`stride-application-junit5` is renamed `stride-application-junit-jupiter`.** Change the artifactId in your
  POM. The name follows the programming model, JUnit Jupiter, not a JUnit version: the module runs on JUnit 6.
  The Java packages are unchanged. It has a module descriptor, `stride.application.junit.jupiter`.

### Configuration

- **Configuration is built on `io.descoped.config:dynamic-configuration`.** It replaces Cantara property-config.
  `ApplicationConfiguration.Builder.configuration(..)` takes a `Consumer<DynamicConfiguration.Builder>`.
- **The order of precedence changed.** Lowest first:
  1. the `META-INF/stride/defaults.properties` of every module on the class path;
  2. components declared in code with the builders;
  3. the application's sources: files, then environment variables, then system properties;
  4. `overrideProperty`.

  Before, values from the builders were merged in after the environment and could not be overridden from outside,
  and arrays were concatenated.
- **Every key must be declared.** A module declares the keys it reads, with their defaults, in its own
  `META-INF/stride/defaults.properties`. An application or a library can do the same. A key declared by two
  modules is an error that names both files. An environment variable or a system property can override only a
  declared key.
- **There are no fallback values in code.** Keys are read with `requireString`, `requireInt` and
  `requireBoolean`.
- **A value that is not what is asked for is not accepted.** `requireBoolean` fails for a key that is missing or
  holds anything but `true` or `false` (in any letter case); it used to return `false`. `requireInt` fails for a
  JSON number with a fraction or outside the range of an `int`; it used to cut the number to fit. The readers
  that take a default (`asBoolean(default)`, `asInt(default)`, `asLong(default)`) give the default in these cases.
- **`services.hk2.defaults.enabled` takes effect.** A named HK2 service found on the class path, with no
  `services.<name>.enabled` key, is now enabled when this key is `true`, which is the default. It used to be left
  out whatever the key said. To keep such a service off, set `services.<name>.enabled=false` in a
  properties file or with `overrideProperty`. To set it from an environment variable or a system property, declare
  the key in your own `META-INF/stride/defaults.properties` first, as for any key.
- **A named service is switched by its own key only.** The key is `services.<name>.enabled`, with the whole name.
  A service named `server` used to be switched by `services.jetty.server.enabled`.
- `Services.service(name)`, `Filters.filter(name)`, `Servlets.servlet(name)` and `Resources.resource(name)` return
  an empty `Optional` for a name that is not declared. They used to return an empty component.
- Every Stride key can now be set by an environment variable or a system property. About 30 keys could not.
- The environment variable for a key is the key in upper case with every character that is not a letter or a
  digit replaced by `_`: `services.jetty.server.config.port` is `SERVICES_JETTY_SERVER_CONFIG_PORT`.
- Stride's own defaults moved from `application-defaults.properties` to `META-INF/stride/defaults.properties`. A
  build that merges jars into one must append the files of that name, not keep one of them.
- `ApplicationConfiguration.builder().build()` without `defaults()` or `testDefaults()` carries Stride's defaults.
  It used to give an empty configuration.
- The default port is `0`, a free port picked by the operating system. The `9090` fallback in code is gone.
- `application.url` is a declared key, empty by default. `Application.url()` returns an `Optional<String>`. It
  used to invent `http://<host>:<port><context-path>`.
- Removed: `JsonMerger`, the constructors that took `ApplicationProperties`, and the `Application.Cors` accessor.
- Removed from core: `DefaultExceptionServletFilter`. Stride never registered it, so it did nothing unless an
  application named it itself. An application that did keeps a copy of the class: it is a few lines.

### Components

- **A stopped application says so.** `start()`, `activate()` and `proceedTo(n)` on a stopped application fail
  with `The application is stopped and cannot be started again; create a new one`. `getHost()`, `getPort()` and
  `getLocalPort()` then return `localhost` and `-1`, as before the server is started. All of these used to fail
  with HK2's `ServiceLocatorImpl(..) has been shut down`.
- `proceedTo(0)` on an application that has not started does nothing. It used to mark the application as
  completed, after which `start()` silently did nothing.
- Asking for the address before the server is up no longer logs an error.
- **An application can hand Stride ready-made objects.** `Components` holds resource, filter and servlet
  instances, and service instances offered for injection by contract and optional name. Pass it to
  `StrideApplication.create(configuration, components)`. HK2 injection still works and is optional.
- A class path with more than one `ApplicationInitializer` is refused at `StrideApplication.create`, naming them.
  The first one found used to be taken silently. A class path with none fails with an
  `IllegalStateException` that says to add `stride-application-core`; it was a `RuntimeException` saying
  `Missing SPI for ..`.
- **`ApplicationInitializer.initialize` takes the components as a second argument.** Implementations must add
  the parameter.
- **Components declared in code are enabled by default.** `Service.builder(name)`, `Filter.builder(name)`,
  `Servlet.builder(name)` and `Resource.builder(name)` used to produce a component that was left out unless
  `.enabled(true)` was called. `.enabled(false)`, or `<kind>.<name>.enabled=false` from a later source, still
  disables one.
- **A filter or servlet instance is always registered.** `filters.<name>.enabled=false` does not remove an
  instance; Stride logs a warning. An application that wants a switch leaves the instance out.
- **Requirements declared on the servlet context initialization are checked.**
  `ServletContextInitialization.builder().validate(..)` was accepted and then ignored, because of a misspelled
  key inside Stride. A required attribute or named service that is missing now stops the application from
  starting, as the same requirement on a servlet always did.
- **Resources read and write JSON with the injectable `ObjectMapper`.** Jersey used a mapper of its own, so the
  mapper Stride offers, and one the application offered with `Components.service(ObjectMapper.class, ..)`, had
  no effect on a resource's JSON. Two things follow:
  - A resource now **ignores unknown properties** in a request body, as Stride's mapper is set up to. It used to
    answer 400. To keep that, offer your own `ObjectMapper`, or set `services.jersey.objectMapper.enabled=false`
    to get Jersey's.
  - An application's own mapper (naming strategy, modules, date format) now applies to its resources.
  - The mapper used is the one an unqualified `@Inject ObjectMapper` gets. An application that offers a mapper
    for another format (YAML, CBOR) under the contract `ObjectMapper` would have its resources' JSON written by
    it: offer such a mapper under its own type.
- `services.jersey.objectMapper.enabled=false` removes the injectable mapper cleanly. Injecting `ObjectMapper`
  then used to fail inside HK2.
- **Servlets and servlet context initializers belong to the server, not to Jersey.** With
  `services.jersey.server.enabled=false` they used to disappear, while filters and `/ping` stayed. They are now
  registered either way.
- **What a servlet requires is checked in full.** A named service required with
  `Servlet.builder(..).validate(..requireNamedService(..))` was never checked; a missing one now stops the start.
- **A servlet class needs a path.** A servlet declared with a class and no `config.pathSpec` used to start and
  answer nowhere. It now fails at startup naming the key, as a servlet instance without a path does.
- A servlet instance that configuration disables is registered with a warning, as a filter instance is.
- The message for a required named service that is missing changed: it names the type without the `class `
  prefix and says who required it, for example `Required service 'java.lang.String' named 'x' for the servlet
  context initialization is NOT available!`.
- `JerseyServerService`'s constructor no longer takes a `ServiceLocator`. HK2 creates that class; an application
  does not.
- **A resource argument that no service provides stops the start.** A resource declared with
  `Resource.builder(..).args(..)` used to be created with `null` for an argument whose named service was
  missing. The application now fails at startup with a message naming the resource, the type and the name.
- **A configured service class keeps its qualifiers.** A class named in `services.<name>.config.class` is bound
  with the qualifier annotations it carries, not only `@Named`. A `@MessageReceiver` class named there now
  receives HK2 topic events; it used to receive none.
- **A configured service class must not declare its own scope.** A class named in
  `services.<name>.config.class` that carries a scope annotation or HK2's `@Service` fails at
  `StrideApplication.create`, with a message naming the key. A `@Named` class is bound under its name.

### Filters

- **Filters run in ascending `config.order`, then by name.** CORS is at 100, authentication at 200, and a filter
  without an order at 1000. Application filters used to run in the order of the configuration's keys.
- A `config.order` that is not a whole number fails at startup. It used to become 1000 silently.
- `ApplicationCORSServletFilter.builder()` allows `PATCH` by default, as the configured filter does.
- Removed: `Filter.Builder.context(..)` and `Filter.context()`. They stored a value nothing read.
- `Service.builder(SomeClass.class)` declares a service of that class. It used to set only the name, and the
  service was never created.
- A filter without `config.pathSpec` applies to `/*`, and one without `config.dispatches` to `REQUEST`. Both used
  to fail at startup.
- An enabled filter with neither a class nor an instance fails at startup, naming the missing key.
- Filters are registered with the server, not with Jersey. They apply to every servlet and to `/ping`, also when
  `services.jersey.server.enabled` is false.

### Authentication

Bearer authentication follows OAuth 2.1 (draft-ietf-oauth-v2-1-16, section 5), RFC 9068 and RFC 8414.

- `SecurityConfiguration` moved to the package `io.descoped.stride.application.security`.
  `ApplicationConfiguration.security()` is replaced by `SecurityConfiguration.from(configuration)`.
- **`security.required-scopes` is space separated.** It was comma separated.
- **Scopes are read from the claim named by `security.scope-claim`**, default `scope`. The silent fallback to
  `scp` is gone: an issuer that puts scopes in `scp` needs `security.scope-claim=scp`.
- **With `security.token-type=at+jwt`, the claims `client_id` and `jti` are required**, besides `iss`, `exp`,
  `aud`, `sub` and `iat`. The `typ` header may be `at+jwt` or `application/at+jwt`.
- **Responses changed:**

  | Request | Before | Now |
  |---|---|---|
  | No credentials | 401, bare `Bearer` challenge | 401, `Bearer realm="…"`, no error code |
  | Another authentication scheme | 401 `invalid_token` | 401 with a challenge, no error code |
  | More than one `Authorization` header, or credentials that are not token68 | 401 `invalid_token` | 400 `invalid_request` |
  | Invalid or expired token | 401 `invalid_token` | 401 `invalid_token` with an `error_description`; an expired token says so |
  | Missing scope | 403 `insufficient_scope` | 403 `insufficient_scope` with an `error_description` and the required scopes |

- New key `security.realm`, default `${application.alias}`. The challenge always carries it.
- Issuer metadata is read from `/.well-known/oauth-authorization-server`, inserted between host and path, and
  then from the OpenID Connect location. Only the OpenID Connect location was tried before.
- Required scopes and the realm are validated at startup against the characters a challenge may carry.
- A missing or malformed `security.issuer` fails at startup with a message that names the key and the value.
  It used to fail with a `NullPointerException` or a message that did not say which setting was wrong.
- **A verifier can be built from keys the application supplies:** `JwtTokenVerifier.withKeys(settings, keys)`.
  The only public way was `discover`, which fetches the issuer's keys over the network, so an application could
  not hold its own key set, or test its secured resources without an issuer.
- Security settings with `enabled` false are not validated, and can no longer be used to authenticate:
  `JwtTokenVerifier.discover`, `withKeys` and `new BearerAuthenticationFilter(settings, verifier)` reject them
  with a message naming `security.enabled`. A handed-in filter used to authenticate with such settings.
- The messages for an issuer whose keys cannot be read name the issuer and the address of the key set.
- **Protected resource metadata (RFC 9728) can be published.** New key `security.resource`, empty by default:
  the https URL clients reach the application at. When it is set, the metadata is served without a token at
  `/.well-known/oauth-protected-resource` followed by the URL's path, and every challenge names the document in
  `resource_metadata`. With the key empty nothing changes.

### Test library

- **`StrideExtension` is new.** `@ExtendWith(StrideExtension.class)` starts a real application with the test
  defaults. `StrideExtension.builder()` in a `@RegisterExtension` field takes the configuration, `Components` and
  the client timeout. Tests get `TestClient`, `TestApplication`, `StrideApplication` and `TestUriResolver` as
  parameters.
- **Test requests time out.** Connecting, and each request up to its response headers, times out after 30
  seconds, or after the duration given to `TestClient.create(server, timeout)`. There was no timeout before.
- A test that runs the application under a context path, with `TestApplication.Builder.contextPath("/api")`,
  writes its paths without it: `get("/ping")` reaches `/api/ping`. The path used to be left out of the address,
  so every request had to carry it.
- A failed request is thrown once as `TestClientException`, with a message naming the method and path.
- `TestClient` is `AutoCloseable` and has one public `send(method, uri, body, handler, headers...)` for methods
  the helpers do not cover.
- `TestServerException` is removed.
- **The package `io.descoped.stride.application.test.tuple` is removed.** Nothing in Stride used it, and a test
  library is not the place for it. For ordered tuples and order-preserving binary keys, add
  `io.descoped.tuple:java-tuple` to your own build. Its API and its encoding (FoundationDB compatible) are
  different, so code that used the old classes must be rewritten against it.
- `ResponseHelper` reports the expected and the actual status the right way round.
