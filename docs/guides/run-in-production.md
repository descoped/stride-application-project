---
title: Run in production
description: Package a Stride application as a jar with its dependencies, run it in a container, configure it from the environment and stop it gracefully.
order: 1
---

# Run in production

In the IDE, or with `mvn exec:java`, Maven builds the class path and nothing outside the machine calls the
application. In production it runs from files you ship, takes its settings from the environment, answers health
checks, and is stopped with a signal. This guide packages the application from [Get started](../getting-started.md)
and runs it with `java` and in a container.

## Package the application

Ship the application jar with its dependencies next to it, in a `lib` directory. Two plugins do this:
`maven-dependency-plugin` copies the runtime dependencies, and `maven-jar-plugin` writes the main class and the
class path into the jar's manifest. `java -jar` reads both, so no start command or Dockerfile names a class or lists
a jar.

Do not merge everything into one jar. Several jars carry a file of the same name that is read from every jar:
`META-INF/stride/defaults.properties` is in `stride-application-config` and in your application,
`META-INF/hk2-locator/default` in `stride-application-core` and `hk2-runlevel`. A merge that keeps one copy loses
configuration keys or services. Separate jars keep every file as it is.

In the `pom.xml` from Get started, name the jar and add the two plugins:

```xml
<build>
    <finalName>greetings</finalName>
    <plugins>
        <!-- maven-surefire-plugin as in Get started, then these two -->
    </plugins>
</build>
```

```xml
<plugin>
    <groupId>org.apache.maven.plugins</groupId>
    <artifactId>maven-dependency-plugin</artifactId>
    <version>3.9.0</version>
    <configuration>
        <includeScope>runtime</includeScope>
        <outputDirectory>${project.build.directory}/lib</outputDirectory>
    </configuration>
    <executions>
        <execution>
            <phase>package</phase>
            <goals>
                <goal>copy-dependencies</goal>
            </goals>
        </execution>
    </executions>
</plugin>
```

```xml
<plugin>
    <groupId>org.apache.maven.plugins</groupId>
    <artifactId>maven-jar-plugin</artifactId>
    <version>3.4.2</version>
    <configuration>
        <archive>
            <manifest>
                <mainClass>com.example.greetings.GreetingApplication</mainClass>
                <addClasspath>true</addClasspath>
                <classpathPrefix>lib/</classpathPrefix>
            </manifest>
        </archive>
    </configuration>
</plugin>
```

- `includeScope` `runtime` leaves out the test dependencies.
- The manifest's `Class-Path` lists every jar as `lib/<file>`, relative to the application jar. Keep `lib` next
  to `greetings.jar` and move them together.

Build and start it:

```console
$ mvn package
$ java -jar target/greetings.jar
```

`target/greetings.jar` and `target/lib` are all the application needs. `main` returns once the application
accepts requests; the JVM keeps running because the server's threads are not daemon threads.

## Configure from the environment

`ApplicationConfiguration.builder().defaults()`, which the `main` method of Get started uses, reads in this order,
later sources winning: the defaults files of every module, `application.properties` from the class path,
`local_override.properties` from the working directory when it exists, environment variables, system properties.

The environment variable for a key is the key in upper case, with each character that is not a letter or a digit
replaced by `_`:

| Key | Environment variable |
|---|---|
| `services.jetty.server.config.host` | `SERVICES_JETTY_SERVER_CONFIG_HOST` |
| `services.jetty.server.config.port` | `SERVICES_JETTY_SERVER_CONFIG_PORT` |
| `services.jetty.server.config.stopTimeout` | `SERVICES_JETTY_SERVER_CONFIG_STOPTIMEOUT` |
| `services.jetty.server.config.forwarded.enabled` | `SERVICES_JETTY_SERVER_CONFIG_FORWARDED_ENABLED` |
| `greeting.salutation` | `GREETING_SALUTATION` |

An environment variable only overrides a key that is declared: by a Stride module, or by your own
`META-INF/stride/defaults.properties`, as `greeting.salutation` is. It never adds a key, so a misspelled variable
has no effect. Declare every key your application reads, and the deployment can set all of them.

The configuration is read once, when it is built. Restart the application to change a value.

```console
$ GREETING_SALUTATION=Howdy java -jar target/greetings.jar
```

## Listen on the right address and port

- `services.jetty.server.config.host` defaults to `localhost`, which only the same machine can reach. In a
  container, or behind a proxy on another host, set it to `0.0.0.0` or the address to listen on.
- `services.jetty.server.config.port` defaults to `0`: the operating system picks a free port. Production needs a
  fixed one. The application of Get started sets `8080` in `application.properties`.

## Answer health checks

Every Stride application answers `GET /ping` with 200 and an empty body. The listener opens at run level 11,
after the application's services at lower run levels have started, so a 200 means they are up. `/ping` does not
check the databases or other systems your application uses. Point the platform's health checks at it.

`/ping` is under the context path, and filters apply to it: with authentication enabled it needs a token unless it
is a public path (see [Authentication](../modules/security.md)).

## Stop gracefully

The `main` method of Get started registers `application.close()` as a shutdown hook. The JVM runs it on `SIGTERM`
and on Ctrl+C. `close()` stops the listener, so new connections are refused, and gives the requests that are
running `services.jetty.server.config.stopTimeout` (default `PT30S`) to finish. Then the web server and the
application's services stop; the order is in [Stop gracefully](../modules/core.md#stop-gracefully). The process
exits with status 143, which is 128 plus the number of `SIGTERM`.

A request still running when the stop timeout ends is cut off: the client sees the connection closed without a
response. The process then takes up to the stop timeout once more to exit.

The platform kills the process when its own grace period ends. `docker stop` waits 10 seconds by default
(`--time`); Kubernetes waits `terminationGracePeriodSeconds`, 30 by default. Make the grace period longer than
twice the stop timeout, or lower the stop timeout:

```console
$ docker stop --time 70 greetings
```

## Build a container image

The image runs on the Eclipse Temurin 25 JRE:

```dockerfile
FROM eclipse-temurin:25-jre
WORKDIR /app
COPY target/lib/ lib/
COPY target/greetings.jar greetings.jar
ENV SERVICES_JETTY_SERVER_CONFIG_HOST=0.0.0.0
EXPOSE 8080
ENTRYPOINT ["java", "-XX:MaxRAMPercentage=75", "-jar", "greetings.jar"]
```

- `lib` is copied before the application jar. The dependencies change less often, so Docker reuses that layer
  when only your code changed.
- The host is `0.0.0.0`: on `localhost` the application is not reachable from outside the container.
- The exec form of `ENTRYPOINT` starts `java` as process 1, so the `SIGTERM` of `docker stop` reaches the JVM.
- `-XX:MaxRAMPercentage` is explained under [JVM settings](#jvm-settings-for-virtual-threads).

```console
$ mvn package
$ docker build -t greetings .
$ docker run -d --name greetings -p 8080:8080 \
    -e GREETING_SALUTATION=Hei greetings
```

## Choose a logging backend

Stride logs through SLF4J and ships no backend. Without one, SLF4J warns at start that no providers were found
and then logs nothing. Add exactly one backend to your dependencies; Get started uses `slf4j-simple`.
`java.util.logging` is routed to SLF4J as well.

Each request is logged at info level through the logger named `jetty`, one line per request. `slf4j-simple`
writes to standard error. Two of its system properties are useful in a container:

```console
$ java -Dorg.slf4j.simpleLogger.logFile=System.out \
    -Dorg.slf4j.simpleLogger.log.jetty=warn \
    -jar target/greetings.jar
```

The first writes to standard output, the second drops the request lines. For JSON lines or another format your
log collector reads, replace `slf4j-simple` with a backend that writes it, such as Logback.

## Run behind a proxy

Core opens one clear-text listener for HTTP/1.1 and HTTP/2 (h2c), and has no TLS. Terminate TLS in the proxy or
load balancer in front of it.

The proxy connects to the application itself, so by default the application sees the proxy's address and
scheme. With `services.jetty.server.config.forwarded.enabled=true` core reads the `Forwarded` header and the
`X-Forwarded-For`, `X-Forwarded-Proto` and `X-Forwarded-Host` headers. The request log and the request's remote
address then show the client, and `UriInfo.getBaseUri()` has the scheme and host the client used.

Enable it only behind a proxy that sets these headers and removes any the client sent. Otherwise a client can
forge its address.

If the proxy forwards a path prefix, set `services.jetty.server.config.context-path` to it, for example `/api`.
Every route moves under it, `/ping` too.

## JVM settings for virtual threads

Every request runs on a new virtual thread, so there is no request thread pool to size. What limits the
application is CPU and heap.

- **CPU.** Virtual threads run on as many carrier threads as the JVM sees processors
  (`Runtime.availableProcessors()`, unless `jdk.virtualThreadScheduler.parallelism` is set). In a container the
  JVM counts the CPU limit: with `--cpus=2` it sees 2. `-XX:ActiveProcessorCount=<n>` overrides the count.
- **Heap.** By default the JVM takes 25 percent of the container's memory for the heap: 128 MB in a 512 MB
  container. A virtual thread that blocks keeps its stack on the heap, so many requests that wait at once use heap.
  `-XX:MaxRAMPercentage=75` gives it 384 MB in the same container and leaves the rest for the JVM itself.
- **Pinning.** Since Java 24, blocking inside `synchronized` no longer holds the carrier thread. A virtual
  thread that blocks with a native method or a foreign function on its stack still does. To find such places,
  record with JFR (`-XX:StartFlightRecording`) and look for the event `jdk.VirtualThreadPinned`. The JRE image
  includes JFR.

Do not keep per-request state in a `ThreadLocal` expecting a thread to be reused: threads are never reused. See
[Threads](../modules/core.md#threads).

## Check that it works

With the container from above running:

```console
$ curl -s -o /dev/null -w '%{http_code}\n' http://localhost:8080/ping
200
$ curl http://localhost:8080/greetings/world
{"message":"Hei, world!"}
$ docker stop greetings
$ docker inspect -f '{{.State.ExitCode}}' greetings
143
```

- At start, the log line `Started oejs.ServerConnector@…` ends with `{0.0.0.0:8080}`: the address and port it
  listens on.
- After `docker stop`, the last log line is `Stopping Jetty server`.
- A request that was running when `docker stop` was sent completes with its response.

## Reference

- [The runtime](../modules/core.md): [Stop gracefully](../modules/core.md#stop-gracefully),
  [Run behind a proxy](../modules/core.md#run-behind-a-proxy), [Threads](../modules/core.md#threads) and
  [Logging](../modules/core.md#logging).
- [Configuration](../modules/config.md#override-a-key-from-the-environment): how keys map to environment variables.
- [Configuration keys](../configuration-keys.md): every key and its default.
