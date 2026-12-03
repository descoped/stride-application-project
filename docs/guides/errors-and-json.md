---
title: Errors and JSON
description: Answer every failure of a resource with a problem details body, and set up the ObjectMapper for records, java.time and unknown properties.
order: 2
---

# Errors and JSON

A REST resource fails in two ways: it throws an exception, or the JSON it reads or writes does not map. Stride
registers no exception mapper of its own, so by default the answers come from Jetty, Jersey and Jackson. They
are of three different kinds, and some of them name your classes. This guide makes every failure answer with
a problem details body (RFC 9457) and sets up the `ObjectMapper` for records and `java.time`.

The examples are one small order service on Stride 0.1.1. Each recipe is proven by a test that starts the
application and sends real requests.

## What happens without mappers

| A resource... | Status | Body |
|---|---|---|
| throws an unexpected exception, such as `IllegalStateException` | 500 | Jetty's error page with the message `Request failed.` |
| throws a `WebApplicationException` without an entity, such as `NotFoundException("...")` | its status | Jetty's error page with the status phrase. The exception's message is dropped. |
| throws a `WebApplicationException` whose response has an entity | its status | That entity, as it is. |
| receives JSON that does not parse, or does not fit the class | 400 | Jackson's message as `text/plain`. It can name your classes, such as `com.example.orders.OrderResource$NewOrder["quantity"]`. |
| returns an object Jackson cannot write, such as an `Instant` without the module | 400 | Jackson's message as `text/plain`. A fault of the server is reported as the client's. |

Jetty's error page is HTML. When the request's `Accept` asks for `application/json`, it is JSON instead:
`{"message":..., "url":..., "status":"500"}`. An unknown path and an unsupported `Content-Type` get the same
page, with 404 and 415. Jersey and Jetty both log the unexpected exception at `WARN`, with its stack trace.

The two Jackson rows come from mappers that Jersey's Jackson support registers itself, for
`JsonParseException` and `JsonMappingException`. Core brings that support (`jersey-media-json-jackson`).

## 1. Write the problem body

RFC 9457 defines one JSON object for errors, served as `application/problem+json` (section 3). Its members are
`type`, `title`, `status`, `detail` and `instance` (section 3.1); this record leaves out `instance`. With the
`type` `about:blank`, the `title` should be the status phrase (section 4.2.1).

```java
package com.example.orders;

import com.fasterxml.jackson.annotation.JsonInclude;
import jakarta.ws.rs.core.Response;

import java.net.URI;

/** A problem details object, RFC 9457 section 3.1. */
@JsonInclude(JsonInclude.Include.NON_NULL)
public record Problem(URI type, String title, int status, String detail) {

    public static final String MEDIA_TYPE = "application/problem+json";

    // RFC 9457 section 4.2.1: no further semantics than the status
    private static final URI ABOUT_BLANK = URI.create("about:blank");

    public static Problem of(Response.StatusType status, String detail) {
        // Jersey knows no phrase for some statuses, such as 422
        String phrase = status.getReasonPhrase();
        String title = phrase == null || phrase.isEmpty() ? null : phrase;
        return new Problem(ABOUT_BLANK, title, status.getStatusCode(),
                detail);
    }

    public static Response response(Response.Status status, String detail) {
        return Response.status(status)
                .type(MEDIA_TYPE)
                .entity(of(status, detail))
                .build();
    }
}
```

`NON_NULL` leaves out a member without a value. The `status` member repeats the status of the response, as
section 3.1.2 requires. Jackson writes the record for the media type `application/problem+json` as it writes
`application/json`.

## 2. Map WebApplicationException

A resource says which status a request gets by throwing a `WebApplicationException`: `BadRequestException`
(400), `ForbiddenException` (403), `NotFoundException` (404), `ClientErrorException(message, status)` for any
other 4xx, `ServerErrorException(message, status)` for a 5xx, and the other subclasses in `jakarta.ws.rs`.
Jersey throws them too: `NotFoundException` for an unknown path, `NotAllowedException` for a method the path
does not have, `NotSupportedException` for a `Content-Type` no method consumes, and `ForbiddenException` when
`@RolesAllowed` denies the caller. One mapper turns all of them into a problem:

```java
package com.example.orders;

import jakarta.ws.rs.WebApplicationException;
import jakarta.ws.rs.core.Response;
import jakarta.ws.rs.ext.ExceptionMapper;

public final class WebApplicationExceptionMapper
        implements ExceptionMapper<WebApplicationException> {

    @Override
    public Response toResponse(WebApplicationException exception) {
        Response response = exception.getResponse();
        var problem = Problem.of(response.getStatusInfo(),
                exception.getMessage());
        // fromResponse keeps the headers, such as Allow on a 405
        return Response.fromResponse(response)
                .type(Problem.MEDIA_TYPE)
                .entity(problem)
                .build();
    }
}
```

The message of the exception becomes the `detail`, so write it for the client. A resource then throws:

```java
@GET
@Path("{id}")
public Order find(@PathParam("id") long id) {
    Order order = orders.get(id);
    if (order == null) {
        throw new NotFoundException("Order " + id + " does not exist.");
    }
    return order;
}
```

`GET /orders/7` answers 404 with
`{"type":"about:blank","title":"Not Found","status":404,"detail":"Order 7 does not exist."}`. An exception Jersey
throws carries a message such as `HTTP 404 Not Found`. A `WebApplicationException` whose response already has an
entity does not reach the mapper: Jersey sends that response as it is.

## 3. Map every other exception to 500

An exception the resource did not mean to throw is a fault of the server. The client gets a 500 without the
message, and the log gets the stack trace once:

```java
package com.example.orders;

import jakarta.ws.rs.core.Response;
import jakarta.ws.rs.ext.ExceptionMapper;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

public final class ServerErrorMapper implements ExceptionMapper<Throwable> {

    private static final Logger log =
            LoggerFactory.getLogger(ServerErrorMapper.class);

    @Override
    public Response toResponse(Throwable exception) {
        log.error("Request failed", exception);
        // the message stays in the log: it is not written for the client
        return Problem.response(
                Response.Status.INTERNAL_SERVER_ERROR, null);
    }
}
```

A mapper for `Throwable` does not take over the other mappers. Jakarta REST chooses the mapper whose type is the
nearest superclass of the exception (Jakarta REST 4.0, section 4.4), so a `NotFoundException` still goes to the
mapper of step 2. RFC 9457 says the `detail` ought to help the client correct the problem, not give debugging
information (section 3.1.4); a 500 has no such help, so it has no `detail`.

## 4. Map JSON errors

Jersey's own mappers for `JsonParseException` and `JsonMappingException` are nearer to those exceptions than a
mapper for `Throwable`, so they keep answering in plain text. Replace them with mappers for the same two types.
Of two mappers for the same type, the one with the highest priority wins, and the highest priority is the
lowest `@Priority` value (sections 4.4 and 4.1.4). Without `@Priority`, Jersey keeps choosing its own.

```java
// the priority makes Jersey choose it over its own mapper for this type
@Priority(1)
public final class MalformedJsonMapper
        implements ExceptionMapper<JsonParseException> {

    @Override
    public Response toResponse(JsonParseException exception) {
        return Problem.response(Response.Status.BAD_REQUEST,
                "The body is not valid JSON.");
    }
}
```

```java
@Priority(1)
public final class JsonMappingMapper
        implements ExceptionMapper<JsonMappingException> {

    private static final Logger log =
            LoggerFactory.getLogger(JsonMappingMapper.class);

    @Override
    public Response toResponse(JsonMappingException exception) {
        if (exception instanceof InvalidDefinitionException) {
            // a type the mapper cannot handle: the server's fault
            log.error("JSON mapping failed", exception);
            return Problem.response(
                    Response.Status.INTERNAL_SERVER_ERROR, null);
        }
        return Problem.response(Response.Status.BAD_REQUEST,
                "The body does not match the expected JSON.");
    }
}
```

`@Priority` is `jakarta.annotation.Priority`; `JsonParseException` is in `com.fasterxml.jackson.core`, the other
two in `com.fasterxml.jackson.databind` and its `exc` package. A wrong type (`"quantity":"two"`), a number out
of range for an `int`, and a JSON array where an object belongs all become the 400. An
`InvalidDefinitionException` means the mapper cannot handle a type at all, such as `Instant` without its module.
That is a 500, whether it happens while reading or writing.

## 5. Register the mappers

A mapper is a JAX-RS provider. Hand the instances to Stride with `Components.resource(..)`, which takes
resources, providers and features:

```java
static Components.Builder components(Clock clock) {
    return Components.builder()
            .service(ObjectMapper.class, objectMapper())
            .resource(new OrderResource(clock))
            .resource(new WebApplicationExceptionMapper())
            .resource(new MalformedJsonMapper())
            .resource(new JsonMappingMapper())
            .resource(new ServerErrorMapper());
}
```

Or name the classes in the configuration, as resources are named, and Jersey creates them:

```java
static ApplicationConfiguration.Builder configuration() {
    return ApplicationConfiguration.builder()
            .defaults()
            .resources(Resources.builder()
                    .resource(Resource.builder("problems")
                            .clazz(WebApplicationExceptionMapper.class))
                    .resource(Resource.builder("malformedJson")
                            .clazz(MalformedJsonMapper.class)));
}
```

Mappers apply to what Jersey serves. A servlet filter answers before Jersey sees the request, so the 403 of the
[CORS filter](../modules/core.md#configure-cors) and the 400, 401 and 403 that the
[security module's](../modules/security.md) filter writes do not pass through them, and neither does `/ping`.

## 6. Set up the ObjectMapper

Resources read and write JSON with the injectable `ObjectMapper`: core's, or the one the application hands in
([core: Use the ObjectMapper](../modules/core.md#use-the-objectmapper)). Core's is a plain Jackson 2 mapper that
ignores unknown properties.

**Records** work with either mapper. A component is a JSON property of the same name; reading calls the
canonical constructor.

**`java.time`** needs Jackson's module, which core does not bring. Add it in the version of `jackson-databind`
your build resolves (2.23.0 with Stride 0.1.1):

```xml
<dependency>
    <groupId>com.fasterxml.jackson.datatype</groupId>
    <artifactId>jackson-datatype-jsr310</artifactId>
    <version>2.23.0</version>
</dependency>
```

Build a mapper with it and hand it in. It replaces core's for injection and for every resource:

```java
static ObjectMapper objectMapper() {
    return JsonMapper.builder()
            .addModule(new JavaTimeModule())
            .disable(SerializationFeature.WRITE_DATES_AS_TIMESTAMPS)
            .disable(DeserializationFeature.FAIL_ON_UNKNOWN_PROPERTIES)
            .build();
}
```

`WRITE_DATES_AS_TIMESTAMPS` off writes an `Instant` as `"2026-12-03T10:15:30Z"`. With it on, the default,
Jackson writes `1796292930.000000000`, and a `LocalDate` as `[2026,12,3]`.

**Unknown properties.** Core's mapper ignores them. A mapper you build rejects them unless you disable
`FAIL_ON_UNKNOWN_PROPERTIES`, as above; with the mappers of step 4 the client gets a 400 problem. Ignore them when
clients may send more than you read, for example a newer client; reject them when a misspelt property must not
pass unnoticed.

**Missing properties** are `null`, or `0` for an `int`. To refuse a body that leaves out a record component,
enable `DeserializationFeature.FAIL_ON_MISSING_CREATOR_PROPERTIES` on the builder; such a body then gets the 400
of step 4.

**An empty body** reaches the method as `null`. `place(NewOrder order)` checks it first:

```java
if (order == null) {
    throw new BadRequestException("The body is missing.");
}
```

## 7. Test it

Start the application with its own wiring and a resource that fails on purpose, then assert on status, media
type and body ([testing](../modules/testing.md)):

```java
static final Clock CLOCK = Clock.fixed(
        Instant.parse("2026-12-03T10:15:30Z"), ZoneOffset.UTC);

@RegisterExtension
static final StrideExtension stride = StrideExtension.builder()
        .configuration(OrderApplication::configuration)
        .components(configuration -> OrderApplication.components(CLOCK)
                .resource(new FailingResource())
                .build())
        .build();

@Test
void anUnknownOrderIsAProblem(TestClient client) {
    var response = client.get("/orders/7")
            .expect404NotFound()
            .response();

    assertEquals("application/problem+json", contentType(response));
    assertEquals("{\"type\":\"about:blank\",\"title\":\"Not Found\","
            + "\"status\":404,\"detail\":\"Order 7 does not exist.\"}",
            response.body());
}

@Test
void anUnexpectedExceptionIsA500WithoutItsMessage(TestClient client) {
    var response = client.get("/failing").response();

    assertEquals(500, response.statusCode());
    assertEquals("application/problem+json", contentType(response));
    assertEquals("{\"type\":\"about:blank\","
            + "\"title\":\"Internal Server Error\",\"status\":500}",
            response.body());
}
```

`contentType(..)` reads the `Content-Type` header of the response. `FailingResource` is a test resource whose
`GET /failing` throws an `IllegalStateException`.

## What to check

- Every error answers `application/problem+json`: a thrown `NotFoundException`, an unknown path, a wrong method,
  malformed JSON and an unexpected exception.
- A 405 still carries its `Allow` header.
- A 500 has no `detail`, and its stack trace is logged once, at `ERROR`.
- No body names a Java class.
- A response with an `Instant` writes text such as `"2026-12-03T10:15:30Z"`, not a number.
- Unknown and missing properties are accepted or refused as you chose.

## Reference

- [Runtime (core)](../modules/core.md): [Use the ObjectMapper](../modules/core.md#use-the-objectmapper),
  [Add a REST resource](../modules/core.md#add-a-rest-resource), and what core sets up in Jersey.
- [Lifecycle and components](../modules/api.md): `Components` and what `resource(..)` takes.
- [Testing](../modules/testing.md): `StrideExtension`, `TestClient` and `ResponseHelper`.
- [Protect an API](protect-an-api.md): the 401 and 403 of the security module.
- [Wire an application](wiring.md): handing in instances, or naming classes for Stride to create.
