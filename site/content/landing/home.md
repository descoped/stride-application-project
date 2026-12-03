---
title: "Stride"
description: >-
  A small Java 25 application stack for REST services: Jetty, Jersey and HK2, started from your own main method,
  and tested against a real server.
eyebrow: "Stride 0.1.1 · Java 25 · Apache License 2.0"
headline: "A small Java application stack for REST services"
subline: >-
  Stride is a library you start from your own main method: an HTTP server, REST resources, a lifecycle, layered
  configuration and a test library. It is not a framework that takes over the application, and it chooses no
  persistence, messaging or clients for you.
primary-label: "Get started"
primary-href: "/docs/getting-started/"
secondary-label: "Documentation"
secondary-href: "/docs/"
---

## A complete application

Your own logic is a plain class. A REST resource is a JAX-RS class that gets what it needs through its constructor.
`main` reads the configuration, builds the objects with `new`, hands them to Stride and starts the server. The code
is condensed from [the sample application](/docs/modules/sample/), which the build compiles and tests.

<!-- label: GreetingResource.java -->
```java
@Path("/greetings")
public final class GreetingResource {
    private final Greetings greetings;

    public GreetingResource(Greetings greetings) {
        this.greetings = greetings;
    }

    @GET
    @Path("{name}")
    @Produces(MediaType.APPLICATION_JSON)
    public Greetings.Greeting greet(@PathParam("name") String name) {
        return greetings.greet(name);
    }
}
```

<!-- label: GreetingApplication.java -->
```java
public static void main(String[] args) {
    var configuration = ApplicationConfiguration.builder()
            .defaults()
            .build();

    var salutation = configuration.requireString("greeting.salutation");
    var components = Components.builder()
            .resource(new GreetingResource(new Greetings(salutation)))
            .build();

    var application = StrideApplication.create(configuration, components);
    Runtime.getRuntime().addShutdownHook(
            new Thread(application::close, "shutdown"));
    application.start();
}
```

```console
$ curl http://localhost:8080/greetings/world
{"message":"Hello, world!"}
```

## The stack inside

`stride-application-core` puts three libraries together and adds a lifecycle and configuration. The versions are
those of Stride 0.1.1. [The runtime](/docs/modules/core/)

### Jetty 12.1

Jetty 12.1.15 with its EE11 servlet layer (Servlet 6.1). One connector serves HTTP/1.1 and clear-text HTTP/2.
When the application stops, requests that are running get 30 seconds to finish. Every application serves
`GET /ping`, which answers 200; filters, authentication included, apply to it.

### Jersey 4

Jersey 4.0.3, Jakarta REST 4.0. JSON is read and written by Jackson 2.23 through one `ObjectMapper`; an
`ObjectMapper` you offer for injection takes its place.

### HK2 4 run levels

Services start level by level, lowest first, and those of one level start at the same time. The web server is
assembled at run level 10 and starts listening at 11. `close()` takes the levels down again.

## Every request on a virtual thread

Platform threads accept connections and select I/O. Each request is handled on a new virtual thread, never a pooled
one, so the request code may block, and the platform thread settings do not limit how many requests run at once.
Services start on virtual threads too. Since Java 24 a `synchronized` block no longer pins its carrier thread. Keep
per-request state in a `ScopedValue`, not a `ThreadLocal`. [Threads](/docs/modules/core/)

<!-- label: JettyServerService.java, in stride-application-core -->
```java
// Platform threads accept and select;
// every request is handled on a new virtual thread.
var threadPool = new QueuedThreadPool(
        jettyConfig.maxThreads(), jettyConfig.minThreads());
threadPool.setName("stride-jetty");
threadPool.setVirtualThreadsExecutor(
        VirtualThreads.perTaskExecutor("stride-http-"));
```

<!-- label: VirtualThreads.java, in stride-application-core -->
```java
public static Executor perTaskExecutor(String namePrefix) {
    var factory = Thread.ofVirtual()
            .name(namePrefix, 0)
            .uncaughtExceptionHandler((thread, e) ->
                    log.warn("Unhandled exception on thread {}",
                            thread.getName(), e))
            .factory();
    return task -> factory.newThread(task).start();
}
```

## Wire by hand, or let HK2 inject

Build your objects with constructors and hand the instances to Stride: resources, filters, servlets. They need no
annotations, and Stride never creates or closes them. When a class that Stride creates should receive one of your
objects, offer it with `service(..)` and take it with `@Inject`. Both ways work in one application.
[Lifecycle and components](/docs/modules/api/)

<!-- label: By hand -->
```java
var components = Components.builder()
        .resource(new PriceResource(prices))
        .build();
```

<!-- label: Through HK2: Jersey creates PriceResource and injects Prices -->
```java
var components = Components.builder()
        .service(Prices.class, prices)
        .build();
var priceResource = Resource.builder("prices")
        .clazz(PriceResource.class);
var configuration = ApplicationConfiguration.builder()
        .defaults()
        .resources(Resources.builder().resource(priceResource))
        .build();
```

## Configuration in layers

Stride declares every key it reads, with its default, in a `META-INF/stride/defaults.properties`, and your
application can declare its own keys the same way. The layers, lowest first: those defaults, components declared in
code, your sources (with `defaults()`: `application.properties`, `local_override.properties`, environment
variables, system properties), and `overrideProperty`. Environment variables
and system properties override keys that are already there and never add one, so a misspelled variable has no
effect. A key declared by two modules is an error. There are no defaults in code: `requireString`, `requireInt` and
`requireBoolean` fail on a missing key. [Configuration](/docs/modules/config/)

<!-- label: src/main/resources/META-INF/stride/defaults.properties -->
```properties
greeting.salutation=Hello
```

<!-- label: src/main/resources/application.properties -->
```properties
application.alias=greetings
services.jetty.server.config.port=8080
```

```console
$ export GREETING_SALUTATION=Howdy
```

## Tests against a real server

`StrideExtension` starts the application on a free port with the configuration and wiring you give it, such as
those of production, and gives each test a `TestClient`. Requests go over HTTP to the real server, and a request that gets no answer
fails after 30 seconds instead of hanging the build. In a static field, one application serves the whole class and
is stopped when the class is done. [Testing](/docs/modules/testing/)

<!-- label: GreetingApplicationTest.java -->
```java
class GreetingApplicationTest {

    @RegisterExtension
    static final StrideExtension stride = StrideExtension.builder()
            .configuration(() -> GreetingApplication.configuration()
                    .overrideProperty("greeting.salutation", "Hei"))
            .components(GreetingApplication::components)
            .build();

    @Test
    void greetsByNameWithTheConfiguredSalutation(TestClient client) {
        var response = client.get("/greetings/Ada")
                .expect200Ok()
                .response();

        assertEquals("{\"message\":\"Hei, Ada!\"}", response.body());
    }
}
```

## Optional modules

Core has none of these. Add a module when you use it.

### Authentication

`stride-application-security` makes the application an OAuth 2.1 resource server. It accepts JWT bearer access
tokens and checks them with Nimbus JOSE+JWT against the keys the issuer publishes. Off until `security.enabled` is
`true`. [Authentication](/docs/modules/security/)

### OpenAPI

`stride-application-openapi` serves the OpenAPI document of your resources at `/openapi.json` and `/openapi.yaml`,
built with Swagger. You register its resource like any other. [OpenAPI](/docs/modules/openapi/)

### Logging

Stride logs through SLF4J and ships no backend. Add the one you use, such as `slf4j-simple` or Logback; the
sample uses `slf4j-simple`. [The sample application](/docs/modules/sample/)

## A small footprint

`stride-application-core` 0.1.1 brings 42 jars at runtime, counted with Maven's `dependency:list` in runtime scope.
They are the three libraries above, Jackson, the Jakarta APIs they implement, and SLF4J. No database driver, no
messaging, no metrics and no logging backend.

<!-- label: The 42 runtime jars of stride-application-core 0.1.1 -->
```text
Stride         stride-application-api, stride-application-config
Configuration  dynamic-configuration
Jetty          jetty-server, jetty-http, jetty-io, jetty-util,
               jetty-security, jetty-session, jetty-ee11-servlet,
               jetty-http2-server, jetty-http2-common, jetty-http2-hpack
Jersey         jersey-container-servlet, jersey-server, jersey-common,
               jersey-client, jersey-hk2, jersey-media-json-jackson,
               jersey-entity-filtering
HK2            hk2-api, hk2-utils, hk2-locator, hk2-extras,
               hk2-metadata-generator, hk2-runlevel,
               aopalliance-repackaged, osgi-resource-locator
Jackson        jackson-core, jackson-databind, jackson-annotations,
               jackson-module-jakarta-xmlbind-annotations
Jakarta APIs   annotation, inject, servlet, ws.rs, validation,
               xml.bind, activation
Other          javassist, slf4j-api, jul-to-slf4j
```

## Add it to your project

Releases are on Maven Central, so the dependency is all you need. Stride needs JDK 25 or newer.
[Get started](/docs/getting-started/)

<!-- label: pom.xml -->
```xml
<dependency>
    <groupId>io.descoped.stride.application</groupId>
    <artifactId>stride-application-core</artifactId>
    <version>0.1.1</version>
</dependency>
<dependency>
    <groupId>io.descoped.stride.application</groupId>
    <artifactId>stride-application-junit-jupiter</artifactId>
    <version>0.1.1</version>
    <scope>test</scope>
</dependency>
```

## What it is for

Microservices and small monoliths that serve REST: an HTTP server, a lifecycle, configuration and real tests, with
every other library your own choice.

## What it is not

Not Spring or Micronaut, and not a Jakarta EE platform. Stride does not choose persistence, messaging, clients,
validation or a logging backend for you, and core has no security, metrics, WebSocket or OpenAPI.

## Read the documentation

One page for each module: what it is for, how to use it, and a reference of its keys and classes.
[The documentation](/docs/)

### Get started

From an empty Maven project to a REST resource with a test. [Get started](/docs/getting-started/)

### The runtime

Services, resources, servlets, filters, run levels, threads and shutdown. [The runtime](/docs/modules/core/)

### The sample

A complete application with its tests, to copy from. [The sample application](/docs/modules/sample/)
