---
title: Get started
description: Build a first Stride application with Maven, a REST resource and a main method, run it, call it, and test it against a real server.
order: 1
---

# Get started

This tutorial builds a small application from an empty Maven project: a REST resource that greets by name, a
`main` method that starts it, and a test that starts the real server and sends it requests. The code is condensed
from the [sample application](modules/sample.md), which the build of Stride compiles and tests.

## Requirements

- JDK 25 or newer. Stride is compiled for Java 25.
- Maven.

## Create the project

Make a Maven project with this `pom.xml`:

```xml
<?xml version="1.0" encoding="UTF-8"?>
<project xmlns="http://maven.apache.org/POM/4.0.0"
         xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"
         xsi:schemaLocation="http://maven.apache.org/POM/4.0.0 https://maven.apache.org/xsd/maven-4.0.0.xsd">
    <modelVersion>4.0.0</modelVersion>

    <groupId>com.example</groupId>
    <artifactId>greetings</artifactId>
    <version>1.0-SNAPSHOT</version>

    <properties>
        <maven.compiler.release>25</maven.compiler.release>
        <project.build.sourceEncoding>UTF-8</project.build.sourceEncoding>
    </properties>

    <dependencies>
        <dependency>
            <groupId>io.descoped.stride.application</groupId>
            <artifactId>stride-application-core</artifactId>
            <version>0.1.1</version>
        </dependency>
        <dependency>
            <groupId>org.slf4j</groupId>
            <artifactId>slf4j-simple</artifactId>
            <version>2.0.20</version>
        </dependency>
        <dependency>
            <groupId>io.descoped.stride.application</groupId>
            <artifactId>stride-application-junit-jupiter</artifactId>
            <version>0.1.1</version>
            <scope>test</scope>
        </dependency>
    </dependencies>

    <build>
        <plugins>
            <plugin>
                <groupId>org.apache.maven.plugins</groupId>
                <artifactId>maven-surefire-plugin</artifactId>
                <version>3.6.1</version>
            </plugin>
        </plugins>
    </build>
</project>
```

- `stride-application-core` is the runtime: Jetty, Jersey and HK2. It brings `stride-application-api` and
  `stride-application-config`.
- `slf4j-simple` is a logging backend. Stride logs through SLF4J and ships no backend, so add the one you use.
- `stride-application-junit-jupiter` is the test library. It brings JUnit Jupiter.
- Maven's default Surefire version depends on the Maven version; the plugin entry pins a current one.

Releases are on Maven Central, so no repository needs to be added.

## Write your logic

Your own logic is a plain class. It knows nothing about Stride, HTTP or injection.
`src/main/java/com/example/greetings/Greetings.java`:

```java
package com.example.greetings;

public final class Greetings {

    private final String salutation;

    public Greetings(String salutation) {
        this.salutation = salutation;
    }

    public Greeting greet(String name) {
        return new Greeting(salutation + ", " + name + "!");
    }

    public record Greeting(String message) {
    }
}
```

## Add a REST resource

A resource is a JAX-RS class. It gets what it needs through its constructor.
`src/main/java/com/example/greetings/GreetingResource.java`:

```java
package com.example.greetings;

import jakarta.ws.rs.GET;
import jakarta.ws.rs.Path;
import jakarta.ws.rs.PathParam;
import jakarta.ws.rs.Produces;
import jakarta.ws.rs.core.MediaType;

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

The record is written as JSON by Jackson, which comes with core.

## Declare your configuration

Declare every key the application reads, with its default, as Stride does for its own. Declare the salutation in
`src/main/resources/META-INF/stride/defaults.properties`:

```properties
greeting.salutation=Hello
```

Because the key is declared, an environment variable (`GREETING_SALUTATION`) or a system property
(`-Dgreeting.salutation=...`) can override it.

Set what differs from Stride's own defaults in `src/main/resources/application.properties`. Without a port, Stride
lets the operating system pick a free one; this application listens on 8080:

```properties
application.alias=greetings
services.jetty.server.config.port=8080
```

## Write the main method

The application reads its configuration, wires its objects with `new`, hands them to Stride and starts.
`src/main/java/com/example/greetings/GreetingApplication.java`:

```java
package com.example.greetings;

import io.descoped.stride.application.api.Components;
import io.descoped.stride.application.api.StrideApplication;
import io.descoped.stride.application.config.ApplicationConfiguration;

public final class GreetingApplication {

    private GreetingApplication() {
    }

    static ApplicationConfiguration.Builder configuration() {
        return ApplicationConfiguration.builder().defaults();
    }

    static Components components(ApplicationConfiguration configuration) {
        var salutation = configuration.requireString("greeting.salutation");
        var greetings = new Greetings(salutation);
        return Components.builder()
                .resource(new GreetingResource(greetings))
                .build();
    }

    public static void main(String[] args) {
        var configuration = configuration().build();
        var components = components(configuration);

        var application = StrideApplication.create(configuration, components);
        Runtime.getRuntime().addShutdownHook(
                new Thread(application::close, "shutdown"));
        application.start();
    }
}
```

- `defaults()` reads Stride's defaults and yours, then `application.properties`, then `local_override.properties`
  from the working directory when it exists, then environment variables and system properties.
- `requireString` fails when the key is missing. There are no defaults in code.
- `configuration()` and `components(..)` are methods of their own so the test below can use the same
  configuration and wiring.
- `close()` lets requests that are running finish, then stops the server.

## Run it

Run the main class, for example with the Exec Maven Plugin:

```console
$ mvn compile exec:java -Dexec.mainClass=com.example.greetings.GreetingApplication
```

## Call it

In another terminal:

```console
$ curl http://localhost:8080/greetings/world
{"message":"Hello, world!"}
```

Every Stride application serves `GET /ping` for health checks. It answers 200:

```console
$ curl -s -o /dev/null -w '%{http_code}\n' http://localhost:8080/ping
200
```

Stop the application with Ctrl+C. Start it again with the salutation overridden from the environment:

```console
$ GREETING_SALUTATION=Howdy mvn compile exec:java -Dexec.mainClass=com.example.greetings.GreetingApplication
```

`/greetings/world` now answers `{"message":"Howdy, world!"}`.

## Test it

`StrideExtension` starts the application on a free port, with the configuration and wiring it uses in production,
and gives each test a `TestClient` that sends real HTTP requests to it.
`src/test/java/com/example/greetings/GreetingApplicationTest.java`:

```java
package com.example.greetings;

import io.descoped.stride.application.test.server.StrideExtension;
import io.descoped.stride.application.test.server.TestClient;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.RegisterExtension;

import static org.junit.jupiter.api.Assertions.assertEquals;

class GreetingApplicationTest {

    @RegisterExtension
    static final StrideExtension stride = StrideExtension.builder()
            .configuration(() -> GreetingApplication.configuration()
                    .overrideProperty("greeting.salutation", "Hei"))
            .components(GreetingApplication::components)
            .build();

    @Test
    void greetsByName(TestClient client) {
        var response = client.get("/greetings/Ada")
                .expect200Ok()
                .response();

        assertEquals("{\"message\":\"Hei, Ada!\"}", response.body());
    }

    @Test
    void answersItsHealthCheck(TestClient client) {
        client.get("/ping").expect200Ok();
    }
}
```

- The extension sets the port to 0, so the test does not use 8080 and can run while the application runs.
- `overrideProperty` wins over every other source, and `components(..)` receives the configuration the server is
  started with, so the resource gets `Hei`.
- In a static field, one application serves every test of the class. It is stopped when the class is done.

```console
$ mvn verify
```

## Next

- [The runtime](modules/core.md): services, resources, servlets, filters, run levels, threads and shutdown.
- [Lifecycle and components](modules/api.md): starting and stopping, and handing Stride the objects you built.
- [Configuration](modules/config.md): keys, layers, environment variables, declaring components in code.
- [Testing](modules/testing.md): the extension, the test client, and testing with fakes.
- [Authentication](modules/security.md) and [OpenAPI](modules/openapi.md): the optional modules.
