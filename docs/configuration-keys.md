---
title: Configuration keys
description: Every configuration key Stride reads, grouped by module and area, with its default and what it does.
order: 2
---

# Configuration keys

Every key that Stride reads is declared, with its default, in the `META-INF/stride/defaults.properties` of the
module that reads it. There is no default in code. This page collects those keys in one place: what each one
does, its default and the values it takes. How configuration is built and read is described in
[modules/config.md](modules/config.md).

## How a key is set

Configuration is a flat set of text keys in layers. A higher layer wins, key by key:

1. The `META-INF/stride/defaults.properties` of every module on the class path. A key declared by two modules is
   an error.
2. Components declared in code with the builders.
3. The application's sources. With `defaults()`: `application.properties` from the class path,
   `local_override.properties` from the working directory, environment variables, then system properties.
4. `overrideProperty(key, value)`.

A properties file can add keys. An environment variable or a system property can only override a key that
another source holds, so a misspelled name has no effect. The environment variable is the key in upper case, with
each character that is not a letter or a digit replaced by `_`:

```properties
# application.properties
application.alias=orders
services.jetty.server.config.port=8080
```

```sh
SERVICES_JETTY_SERVER_CONFIG_PORT=9090
SERVICES_JETTY_SERVER_CONFIG_CONTEXT_PATH=/api
java -Dservices.jetty.server.config.port=9090 ...
```

A value may refer to another key with `${other.key}`. The security module's defaults use this:
`security.realm=${application.alias}` follows the alias unless it is set itself.

Value types used on this page:

- **boolean**: `true` or `false`, in any letter case.
- **int**: a whole number.
- **duration**: an ISO-8601 duration, such as `PT30S` or `PT2M`. `30s` is not one.
- **list**: comma separated, with spaces around each item ignored. Scopes are the exception: they are separated
  by spaces, as in OAuth.

`build()` does not check values. A missing or malformed value fails when it is read, which for most of these
keys is while the application starts. The details, and the exact names the environment lookup tries, are in
[Layers and precedence](modules/config.md#layers-and-precedence) and
[Override a key from the environment](modules/config.md#override-a-key-from-the-environment).

## Application

Declared by `stride-application-config`. Core does not use the three `application.*` keys itself: the OpenAPI
module puts them in its document, and the security module takes its default realm from the alias.

| Key | Default | Meaning |
|---|---|---|
| `logging.verbose` | `false` | With debug logging on, log each named service as enabled or disabled, the configured services, and each run level reached. |
| `application.alias` | `default` | The application's name. The OpenAPI document is titled `<alias> API`. `security.realm` defaults to it. |
| `application.version` | `unknown` | The version in the OpenAPI document. |
| `application.url` | empty | The address clients reach the application at, for example `https://api.example.com/v1`. Stride cannot know it: the port may be picked by the operating system and a proxy may sit in front. When set, the OpenAPI document lists it as its server. |

## HK2

Declared by `stride-application-config`, read by core. HK2 starts services by run level; see
[modules/core.md](modules/core.md).

| Key | Default | Meaning |
|---|---|---|
| `services.hk2.defaults.enabled` | `true` | Whether a named service that HK2 finds on the class path is on when neither `services.<name>.enabled` nor `services.hk2.<name>.enabled` is set. Stride's own services have their own keys, so `false` does not switch them off. |
| `services.hk2.threadpolicy` | `FULLY_THREADED` | HK2's run level threading policy. `FULLY_THREADED` starts the services of one run level in parallel. `USE_NO_THREADS` starts them one after another on the calling thread. Any other value fails at start. |
| `services.hk2.threadcount` | `20` | With `FULLY_THREADED`, how many services of one run level may start at the same time, each on its own virtual thread. |
| `services.hk2.DefaultRunLevelContext.enabled` | `true` | HK2's run level context. Run levels need it: with `false` the application fails to start. |
| `services.hk2.SystemInjectResolver.enabled` | `true` | Declared for HK2's injection resolver. HK2 adds that service itself, not through the class-path discovery these switches act on, so `false` does not switch it off. |
| `services.hk2.HK2TopicDistributionService.enabled` | `true` | Declared for HK2's topic distribution service. Stride adds it in code, not through class-path discovery, so `false` does not switch it off. |

## Jetty

Declared by `stride-application-config`, read by core when it assembles the server. For the settings that matter
in a deployment, see [Run in production](guides/run-in-production.md).

| Key | Default | Meaning |
|---|---|---|
| `services.jetty.server.enabled` | `true` | The service `jetty.server`, which assembles the server, its filters, servlets and `/ping` at run level 10. |
| `services.jetty.start.enabled` | `true` | The service `jetty.start`, which starts the listener at run level 11. With `false` the listener is not started. |
| `services.jetty.server.config.host` | `localhost` | The address the listener binds to. `localhost` is not reachable from another machine or container; use `0.0.0.0` for every interface. |
| `services.jetty.server.config.port` | `0` | The port, an int. `0` lets the operating system pick a free one, which `StrideApplication.getLocalPort()` returns. |
| `services.jetty.server.config.context-path` | `/` | The path every route is under, `/ping` included. |
| `services.jetty.server.config.minThreads` | `10` | The fewest platform threads that accept connections and select I/O. Each request runs on its own virtual thread, so this does not limit concurrent requests. |
| `services.jetty.server.config.maxThreads` | `150` | The most of those platform threads. It does not limit concurrent requests either. |
| `services.jetty.server.config.outputBufferSize` | `32768` | The response output buffer, in bytes. |
| `services.jetty.server.config.requestHeaderSize` | `16384` | The largest request header, in bytes. |
| `services.jetty.server.config.idleTimeout` | `PT30S` | How long a connection may be idle, a duration. |
| `services.jetty.server.config.acceptQueueSize` | `1024` | How many new connections may wait to be accepted. One that arrives when the queue is full is refused or reset. The operating system caps the number. With `0` or less the listener gets the Java default of 50. |
| `services.jetty.server.config.stopTimeout` | `PT30S` | How long requests that are running when the server stops get to finish, a duration. No new requests are accepted meanwhile. |
| `services.jetty.server.config.http2.enabled` | `true` | Serve HTTP/2 without TLS (h2c) next to HTTP/1.1 on the same port. |
| `services.jetty.server.config.forwarded.enabled` | `false` | Trust the `Forwarded` and `X-Forwarded-*` headers for the request's scheme, host and client address. Enable it only behind a proxy that sets or strips them, since a client can send them too. |

Nothing limits the number of concurrent requests by default. An application that needs a ceiling adds a filter
with a low order that admits a bounded number of requests.

## Jersey

Declared by `stride-application-config`, read by core.

| Key | Default | Meaning |
|---|---|---|
| `services.jersey.objectMapper.enabled` | `true` | The service `jersey.objectMapper`, which offers Stride's Jackson `ObjectMapper` for injection. It ignores unknown properties when it reads JSON. Resources read and write JSON with the injectable mapper; one the application offers wins over Stride's. With `false`, and no mapper of the application's, Jersey uses its own. |
| `services.jersey.server.enabled` | `true` | The service `jersey.server`, which registers the REST resources at run level 10. With `false` there are no resources; filters, servlets and `/ping` still work. |
| `services.jersey.server.config.mediaTypes.yaml` | `application/yaml` | A request for `/x.yaml` is served as `/x` with `Accept: application/yaml`. |
| `services.jersey.server.config.mediaTypes.txt` | `text/plain` | The same for `.txt`. |
| `services.jersey.server.config.mediaTypes.schema` | `application/schema+json` | The same for `.schema`. |
| `services.jersey.server.config.mediaTypes.html` | `text/html` | The same for `.html`. |
| `services.jersey.server.config.mediaTypes.json` | `application/json` | The same for `.json`. |

Every key under `services.jersey.server.config.mediaTypes` is read, so a properties file can add a suffix, for
example `services.jersey.server.config.mediaTypes.csv=text/csv`.

## CORS

Declared by `stride-application-config`. The filter is core's `ApplicationCORSServletFilter`. A request without
an `Origin` header passes it untouched.

| Key | Default | Meaning |
|---|---|---|
| `filters.cors.enabled` | `true` | Whether the CORS filter is registered. |
| `filters.cors.config.class` | `io.descoped.stride.application.cors.ApplicationCORSServletFilter` | The filter class. |
| `filters.cors.config.pathSpec` | `/*` | The paths the filter applies to. |
| `filters.cors.config.order` | `100` | Its place in the chain: before the security filter (200) and application filters (1000), so requests the security filter rejects still carry CORS headers. |
| `filters.cors.config.dispatches.0` | `FORWARD` | First dispatcher type the filter applies to. |
| `filters.cors.config.dispatches.1` | `REQUEST` | Second dispatcher type. |
| `filters.cors.config.origin` | `*` | `*`, or a list of exact origins. A request from any other origin gets `403`. |
| `filters.cors.config.credentials` | `false` | With `true`, answers carry `Access-Control-Allow-Credentials: true`. It needs a list of origins: `true` with `*` fails at start. |
| `filters.cors.config.headers` | `origin, content-type, accept, authorization` | The request headers a preflight may ask for, compared without regard to case. A preflight that asks for another gets `403`. |
| `filters.cors.config.methods` | `GET, POST, PUT, PATCH, DELETE, OPTIONS, HEAD` | The methods a preflight may ask for. A preflight that asks for another gets `403`. |
| `filters.cors.config.max-age` | `86400` | How long, in seconds, a browser may cache a preflight answer. |

## Security

Declared by `stride-application-security`; these keys exist only when that module is on the class path. The
values are checked only when `security.enabled` is `true`, and a value that fails a check stops the start with a
message that names the key. The module is described in [modules/security.md](modules/security.md), and how to use
it in [Protect an API](guides/protect-an-api.md).

| Key | Default | Meaning |
|---|---|---|
| `security.enabled` | `false` | Switches authentication on. |
| `security.issuer` | empty | The authorization server's issuer identifier: an absolute https URL without credentials, query or fragment. A token's `iss` must equal it. At start, the issuer's metadata is read from `/.well-known/oauth-authorization-server`, then `/.well-known/openid-configuration`, to find its keys. Required when enabled. |
| `security.audiences` | empty | This resource server's identifiers, a list. A token's `aud` must contain one of them. Required when enabled. |
| `security.algorithms` | `RS256` | The accepted signature algorithms, a list of `RS256`, `RS384`, `RS512`, `PS256`, `PS384`, `PS512`, `ES256`, `ES384`, `ES512`. |
| `security.token-type` | `at+jwt` | `at+jwt`: tokens follow the JWT profile for access tokens (RFC 9068). `JWT`: tokens of an authorization server that does not follow it; `client_id` and `jti` are then not required. |
| `security.public-paths` | empty | Exact paths, within the context path, that need no token, a list. A path must start with `/` and cannot contain `*`, `;`, `%` or `..`. |
| `security.required-scopes` | empty | Scopes every authenticated request needs, separated by spaces. A token without them gets `403`. |
| `security.scope-claim` | `scope` | The claim that holds the granted scopes. |
| `security.roles-claim` | `roles` | The claim that holds the roles. |
| `security.realm` | `${application.alias}` | The realm named in the `WWW-Authenticate` challenge: printable ASCII without a quote or a backslash. |
| `security.clock-skew-seconds` | `30` | The tolerance of a token's time checks, an int from 0 to 300. |
| `security.resource` | empty | This resource server's resource identifier (RFC 9728): an absolute https URL without credentials or fragment. When set, its protected resource metadata is served without a token and every challenge names it. |

The module also declares its filter, in the same keys a filter of your own would use:

| Key | Default | Meaning |
|---|---|---|
| `filters.security.enabled` | `${security.enabled}` | Whether Stride creates the filter. It follows `security.enabled`. |
| `filters.security.config.class` | `io.descoped.stride.application.security.BearerAuthenticationFilter` | The filter class. |
| `filters.security.config.pathSpec` | `/*` | The paths the filter covers. |
| `filters.security.config.order` | `200` | After CORS (100), before application filters (1000). |
| `filters.security.config.dispatches.0` to `.4` | `REQUEST`, `FORWARD`, `INCLUDE`, `ASYNC`, `ERROR` | The dispatcher types the filter applies to. |

The OpenAPI module declares no keys. It reads `application.*`, and it declares bearer authentication in its
document when a filter named `security` is enabled or handed in.

## Keys of a component

A component is a service, filter, servlet or resource that Stride creates from the configuration. Its keys are
under `<kind>.<name>`, and the name may contain dots (`jetty.server`). The builders in code write these keys
(see [Declare components](modules/config.md#declare-components)); a properties file can write them too.

Unlike the keys above, these are not in a defaults file: the names are yours, so they cannot be declared ahead.
Two consequences:

- A missing setting falls back to the default in the tables below, which lives in code.
- An environment variable or system property can override only the settings that a builder or a file wrote. For
  a filter made with `Filter.builder`, `pathSpec`, `order` and the first dispatcher type are always declared.

A component written in a file is disabled unless it says `enabled=true`. One declared with a builder is enabled
unless it calls `enabled(false)`.

```properties
filters.audit.enabled=true
filters.audit.config.class=com.example.AuditFilter
filters.audit.config.order=500
```

### Services

| Key | Default | Meaning |
|---|---|---|
| `services.<name>.enabled` | `false` in a file, `true` with a builder | Whether Stride creates the service. For a named service that HK2 finds on the class path, the switch is this key, then `services.hk2.<name>.enabled`, then `services.hk2.defaults.enabled`. |
| `services.<name>.config.class` | none | The class Stride creates at the service's run level. It must not carry a scope annotation or HK2's `@Service`. Without a class, the entry configures a service HK2 finds by itself under that name. |
| `services.<name>.config.runLevel` | none | The run level, an int. Application services use 1 to 9: the web server is assembled at 10 and the listener starts at 11. Without one, the service is created the first time it is asked for. |
| `services.<name>.metadata.<property>` | none | Free text, read back with `service.metadata().value(property)`. For a service HK2 finds by itself it is also added to the HK2 descriptor's metadata. |

### Filters

| Key | Default | Meaning |
|---|---|---|
| `filters.<name>.enabled` | `false` in a file, `true` with a builder | Whether the filter is registered. A filter instance handed in under this name is registered even with `false`, with a warning. |
| `filters.<name>.config.class` | none | The filter class. An enabled filter needs a class or an instance handed in; with neither, the start fails. |
| `filters.<name>.config.pathSpec` | `/*` | The paths the filter applies to. |
| `filters.<name>.config.order` | `1000` | Its place in the chain, an int. Filters run in ascending order, then by name. Anything but a whole number fails at start. |
| `filters.<name>.config.dispatches.<index>` | `REQUEST` | The dispatcher types: `REQUEST`, `FORWARD`, `INCLUDE`, `ASYNC`, `ERROR`. |

### Servlets

| Key | Default | Meaning |
|---|---|---|
| `servlets.<name>.enabled` | `false` in a file, `true` with a builder | Whether the servlet is registered. A servlet instance handed in under this name is registered even with `false`, with a warning. |
| `servlets.<name>.config.class` | none | The servlet class. Not needed when an instance is handed in. |
| `servlets.<name>.config.pathSpec` | none | The paths the servlet serves. Required: an enabled servlet without one fails at start. |
| `servlets.<name>.config.binding.<attribute>` | none | The name of a service declared under `services`. Stride puts that service into the servlet context attribute `<attribute>`. |
| `servlets.<name>.config.validation.requires.servletContextAttributes.<index>` | none | A servlet context attribute that must be set, or the start fails. |
| `servlets.<name>.config.validation.requires.namedServices.<index>.type`, `.named` | none | A service of that type and name that must exist, or the start fails. |

### Resources

| Key | Default | Meaning |
|---|---|---|
| `resources.<name>.enabled` | `false` in a file, `true` with a builder | Whether the resource is registered. |
| `resources.<name>.config.class` | none | The resource class. |
| `resources.<name>.config.args.<index>.class`, `.named` | none | Constructor arguments: a service of that type and name for each, passed to the constructor with exactly those parameter types. Without arguments Jersey creates the class. |

### Servlet context initializers

There is one set of these, not one per name.

| Key | Default | Meaning |
|---|---|---|
| `initializers.config.classes.<index>` | none | Classes that implement `ServletContextInitializer`, run in order before the servlets are registered. |
| `initializers.config.validation.requires.servletContextAttributes.<index>` | none | A servlet context attribute that must be set once every initializer has run. |
| `initializers.config.validation.requires.namedServices.<index>.type`, `.named` | none | A service of that type and name that must exist once every initializer has run. |

## Your own keys

An application or library declares its keys the same way, in its own
`src/main/resources/META-INF/stride/defaults.properties`, and reads them with `requireString`, `requireInt` or
`requireBoolean`. The sample application declares `greeting.salutation=Hello`, which `GREETING_SALUTATION` or
`-Dgreeting.salutation` then overrides. See
[Declare your own keys](modules/config.md#declare-your-own-keys) and [modules/sample.md](modules/sample.md).
