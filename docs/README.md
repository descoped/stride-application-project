---
title: Documentation
description: What Stride is, how its modules fit together, how a request is served, and where to read next.
order: 0
---

# Stride developer documentation

Stride is a small Java 25 stack for REST services and small monoliths. It gives an application an HTTP server
(Jetty), REST resources (Jersey), a lifecycle that starts and stops services in order (HK2 run levels),
layered configuration and a test library that starts the real server. It does not choose persistence,
messaging, HTTP clients, validation or a logging backend: you add the libraries you use. You build your own
objects with `new` and hand them to Stride; HK2 injection is there when you want it, never required. Stride is
not Spring or Micronaut, and not a Jakarta EE platform.

## The modules

All artifacts have the group id `io.descoped.stride.application`. An application depends on
`stride-application-core`, which brings `api` and `config`, and on `stride-application-junit-jupiter` in test
scope. Security and OpenAPI are separate so that an application that does not use them does not carry Nimbus or
Swagger.

| Module | Depends on | Brings | Needed |
|---|---|---|---|
| `stride-application-config` | no Stride module | `dynamic-configuration`, Jackson databind | Always; comes with core. |
| `stride-application-api` | config | `StrideApplication`, `Components`, the `ApplicationInitializer` SPI; HK2 API, SLF4J API | Always; comes with core. |
| `stride-application-core` | api, config | Jetty 12.1 with HTTP/2, Jersey 4 with Jackson JSON, HK2 run levels, CORS | Always: the runtime. |
| `stride-application-junit-jupiter` | api; config and core from the application | `StrideExtension`, `TestClient`, JUnit Jupiter | In test scope. |
| `stride-application-security` | config; core at run time | JWT bearer authentication with Nimbus JOSE+JWT | Optional. |
| `stride-application-openapi` | api, config; core at run time | The OpenAPI document, with Swagger | Optional. |
| `stride-application-sample` | core, security | A complete, tested application | Not published; read it. |

`api` holds the contract and no server. `StrideApplication.create` finds the runtime through the Java
`ServiceLoader`, and core is that runtime. With none on the class path, or more than one, `create` throws an
`IllegalStateException` that says so.

## From main() to a served request

### Configuration

`ApplicationConfiguration.builder()` resolves the configuration once, in layers. A later layer wins:

1. The `META-INF/stride/defaults.properties` of every module on the class path. Together they declare every key
   that is read, with its default. A key declared by two modules is an error.
2. The services, filters, servlets and resources the application declares in code with the builders.
3. The application's sources. With `defaults()` these are `application.properties` from the class path,
   `local_override.properties` from the working directory, environment variables, then system properties.
4. Values set with `overrideProperty`.

Environment variables and system properties override only keys that are declared; any other name is ignored.
Stride reads its keys with no fallback in code, so each key has one default, in one file, that you can look up.
See [configuration](modules/config.md) and the [configuration keys](configuration-keys.md).

### Create

`StrideApplication.create(configuration, components)` makes an HK2 service locator and registers the
configuration, the `Components` the application wired itself, and the services named in the configuration.
Nothing starts and nothing listens yet.

### Start: run levels

`start()` moves the application up through run levels, lowest first, and returns when it accepts requests.

| Run level | What happens |
|---|---|
| up to 9 | The application's own services start. Services of one level start at the same time, each on its own virtual thread. |
| 10 | The web server is assembled: filters, `/ping`, servlets, then Jersey with the REST resources. Nothing listens yet. |
| 11 | The Jetty listener opens. |
| above 11 | Services that need the listener up. |

`RunLevelConstants.WEB_SERVER_RUN_LEVEL` is 10; the listener service is one level above it. Opening the
listener last means no request arrives before every filter and resource is in place. `activate()` stops at run
level 9, with services running and no web server. If a service fails, `start()` throws.

### A request

1. Jetty's connector accepts the connection and selects I/O on platform threads named `stride-jetty`. It
   speaks HTTP/1.1 and, by default, clear-text HTTP/2 (h2c). Stride has no TLS: terminate it in front of the
   application.
2. Each request is handled on a new virtual thread named `stride-http-N`. Threads are not pooled and nothing
   limits concurrent requests, so blocking code is fine; per-request state belongs in a `ScopedValue`, not a
   `ThreadLocal`.
3. If the application offers a Jetty `SecurityHandler` as a service, it sees the request before the filters.
   Without one there is none.
4. The servlet filters run in ascending order, then by name: CORS at 100, the bearer authentication of the
   security module at 200 when it is enabled, and the application's filters at 1000 unless they set an order.
   CORS runs first so that a preflight is answered without a token and a rejected request still carries the
   CORS headers.
5. The servlet whose path matches answers: `/ping`, one of the application's servlets, or Jersey, which takes
   every other path. Jersey calls the resource method and reads and writes JSON with the injectable
   `ObjectMapper`: the application's own if it offers one, otherwise Stride's.
6. Jetty logs the request through the SLF4J logger `jetty`.

### Stop

`close()` and `stop()` take the run levels down to 0 in reverse order. At level 11 the listener stops taking
new requests and running requests get `services.jetty.server.config.stopTimeout` (default 30 seconds) to
finish. Then the web server and the application's services stop; a service that implements HK2's `PreDestroy`
is told. Stride does not close the objects handed in with `Components`: they belong to the application. A
stopped application cannot be started again. Register `close()` as a shutdown hook so that `SIGTERM` stops the
application this way.

## Where to go next

Start with [Get started](getting-started.md). It builds a first application and its test against a real
server.

The guides solve one task each:

- [Run in production](guides/run-in-production.md): package the jar, run it in a container, configure it from
  the environment, stop it gracefully, and set up logging and a proxy.
- [Errors and JSON](guides/errors-and-json.md): answer every failure with a problem details body (RFC 9457)
  and set up the `ObjectMapper`.
- [Protect an API](guides/protect-an-api.md): accept JWT bearer tokens from an OAuth 2.1 authorization server.
- [Wiring](guides/wiring.md): build your objects yourself and hand them in, or let HK2 inject them.
- [A larger application](guides/larger-application.md): split an application into features, open a pool at a
  run level, and test each feature on a real server.

[Configuration keys](configuration-keys.md) lists every key with its default.

The module pages are the reference: what each module is for, how to use it, and its keys and classes.

| Document | Module | Read it to |
|---|---|---|
| [The runtime](modules/core.md) | `stride-application-core` | Add services, REST resources, servlets and filters; understand run levels, threads and shutdown. |
| [Lifecycle and components](modules/api.md) | `stride-application-api` | Create, start and stop an application, and hand Stride the objects you built yourself. |
| [Configuration](modules/config.md) | `stride-application-config` | Declare and read keys, override them from the environment, and declare components in code. |
| [Testing](modules/testing.md) | `stride-application-junit-jupiter` | Test an application with a real server and real requests. |
| [Authentication](modules/security.md) | `stride-application-security` | Optional. Protect an application with JWT bearer tokens. |
| [OpenAPI](modules/openapi.md) | `stride-application-openapi` | Optional. Serve the OpenAPI description of your resources. |
| [The sample application](modules/sample.md) | `stride-application-sample` | See a complete, tested application to copy from. |

What changed between versions is in the [changelog](../CHANGELOG.md). The repository's
[README](../README.md) shows the Maven dependencies.
