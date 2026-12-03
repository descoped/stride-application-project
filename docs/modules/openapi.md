---
title: OpenAPI (openapi)
description: Serve the OpenAPI document of a Stride application's JAX-RS resources at /openapi.json and /openapi.yaml.
order: 6
---

# OpenAPI

`stride-application-openapi` serves the OpenAPI document of your application: a machine-readable description of
its REST resources, their paths, parameters and responses. The document is produced by Swagger from the JAX-RS
annotations on your resource classes. Add the module when clients, gateways or documentation tools need that
description. It is optional: [core](core.md) does not bring Swagger.

## Maven dependency

```xml
<dependency>
    <groupId>io.descoped.stride.application</groupId>
    <artifactId>stride-application-openapi</artifactId>
    <version>0.1.1</version>
</dependency>
```

The module depends on `stride-application-config` and `stride-application-api`, not on core. The application
depends on `stride-application-core` as well: core runs the server and registers the resource.

The module brings `swagger-jaxrs2-jakarta` 2.2.56, and with it the Swagger annotations. Swagger in turn brings
`swagger-core-jakarta`, `swagger-models-jakarta`, `swagger-annotations-jakarta`, `swagger-integration-jakarta`,
`classgraph`, `javassist`, `commons-lang3`, `jakarta.validation-api`, `jackson-dataformat-yaml`, `snakeyaml`,
`jackson-datatype-jsr310` and the Jackson JSON provider for Jakarta REST (`jackson-jakarta-rs-json-provider`,
`jackson-jakarta-rs-base`, `jackson-module-jakarta-xmlbind-annotations`).

An application that has a module descriptor adds:

```java
requires stride.application.openapi;
```

and, when its own classes use the Swagger annotations:

```java
requires io.swagger.v3.oas.annotations;
```

## Serve the document

Adding the jar is not enough. The module has one resource class, `ApplicationOpenApiResource`, and nothing
registers it for you. Register it by class, like any other resource (see [config.md](config.md)):

```java
import io.descoped.stride.application.config.ApplicationConfiguration;
import io.descoped.stride.application.config.Resource;
import io.descoped.stride.application.config.Resources;
import io.descoped.stride.application.openapi.ApplicationOpenApiResource;

var configuration = ApplicationConfiguration.builder()
        .defaults()
        .resources(Resources.builder()
                .resource(Resource.builder("pets")
                        .clazz(PetResource.class))
                .resource(Resource.builder("openapi")
                        .clazz(ApplicationOpenApiResource.class)))
        .build();
```

A resource declared with the builder is enabled unless it says otherwise, so `.enabled(true)` is not needed.

Jersey creates the resource and injects the `ApplicationConfiguration` and the `Components` into its constructor.

The document is then served at three addresses:

| Request | Answer |
|---|---|
| `GET /openapi.json` | The document as JSON, `application/json` |
| `GET /openapi.yaml` | The document as YAML, `application/yaml` |
| `GET /openapi` | JSON or YAML, chosen by the `Accept` header |

The `.json` and `.yaml` suffixes work because Stride maps them to media types, with the keys
`services.jersey.server.config.mediaTypes.json` and `services.jersey.server.config.mediaTypes.yaml`
(see [Configuration keys](#configuration-keys)).

The document is pretty-printed. The resource is a singleton, so the description is built once, not for every
request. It does not list `/openapi` itself.

The document describes the resources registered with Stride: the classes declared in the configuration and the
instances handed in with `Components`. That is what the application serves. A class annotated with `@Path` that
is only on the class path is not described, and neither is a resource that is declared disabled.

## Annotate your resources

Plain JAX-RS annotations are enough. This resource appears in the document as the path `/pets/{name}` with a
`get` operation:

```java
import jakarta.ws.rs.GET;
import jakarta.ws.rs.Path;
import jakarta.ws.rs.PathParam;
import jakarta.ws.rs.Produces;
import jakarta.ws.rs.core.MediaType;

@Path("/pets")
public class PetResource {

    public record Pet(String name) {
    }

    @GET
    @Path("/{name}")
    @Produces(MediaType.APPLICATION_JSON)
    public Pet pet(@PathParam("name") String name) {
        return new Pet(name);
    }
}
```

To say more, add the Swagger annotations from the package `io.swagger.v3.oas.annotations`. They come with the
module. For example, `@Operation(hidden = true)` keeps a method out of the document; the module uses it on its
own two methods.

### Mark an operation as needing no token

When the document declares the bearer scheme (see [below](#declare-bearer-authentication)), every operation
requires it. To describe one operation as open, give it a single security requirement named `none`. The constant
`ApplicationOpenApiSpecFilter.NO_AUTHENTICATION` holds that name:

```java
import io.descoped.stride.application.openapi.ApplicationOpenApiSpecFilter;
import io.swagger.v3.oas.annotations.security.SecurityRequirement;

@GET
@Path("/status")
@SecurityRequirement(name = ApplicationOpenApiSpecFilter.NO_AUTHENTICATION)
public String status() {
    return "ok";
}
```

The module replaces that requirement with an empty one, which in OpenAPI means "no security":

```json
"/status": { "get": { "security": [ {} ] } }
```

The other operations carry no requirement of their own and follow the document's.

Use it on the operations behind the paths listed in `security.public-paths`. The annotation changes the document
only: it does not open the path. Whether a path needs a token is decided by the security filter: see
[security.md](security.md).

## Set the title and version

The title is the value of `application.alias` followed by ` API`. The version is `application.version`.

```properties
application.alias=petstore
application.version=1.2.3
```

gives

```yaml
info:
  title: petstore API
  version: 1.2.3
```

With the defaults the title is `default API` and the version is `unknown`.

## Add a server entry

A server entry tells clients the address the API is reached at. Stride cannot know it: the application may listen
on a port picked by the operating system and sit behind a proxy. So the document has no `servers` element unless
you set `application.url`:

```properties
application.url=https://api.example.test/v1
```

The document then has one server entry with that URL. An empty or blank value means "not known" and adds nothing.

## Declare bearer authentication

The document declares bearer authentication when a filter named `security` is in force. That is the name the
[security module](security.md) gives its authentication filter. It holds in either of two cases:

- the configuration has a filter named `security` that is enabled. With `stride-application-security` on the
  class path, that is the case when `security.enabled=true`, because the module declares
  `filters.security.enabled=${security.enabled}`;
- the application handed in a filter instance named `security` (`Components` is in
  `io.descoped.stride.application.api`):

  ```java
  Components components = Components.builder()
          .filter("security", myAuthenticationFilter)
          .build();
  ```

The document then has a security scheme named `bearerAuth` (type `http`, scheme `bearer`, bearer format `JWT`)
and a document-wide security requirement for it:

```json
{
  "components": {
    "securitySchemes": {
      "bearerAuth": { "type": "http", "scheme": "bearer", "bearerFormat": "JWT" }
    }
  },
  "security": [ { "bearerAuth": [] } ]
}
```

The document describes what is enforced, not what a setting asks for. Setting `security.enabled=true` without
the security module on the class path enables no filter, so nothing is declared.

## Turn it off

Do not register the resource, or register it disabled:

```java
Resource.builder("openapi")
        .enabled(false)
        .clazz(ApplicationOpenApiResource.class)
```

A disabled resource is not registered, so nothing answers at `/openapi`.

The builder's value is a default that the application's sources can override. A resource named `openapi` is
also switched off by a property, in `application.properties` or with `overrideProperty`:

```properties
resources.openapi.enabled=false
```

Because the builder declares the key, an environment variable or a system property can set it too
(`-Dresources.openapi.enabled=false`), with `defaults()` or `testDefaults()`. The key follows the name given to
`Resource.builder`.

## Test it

Start the real application and read the document. `TestApplication` and `TestClient` are in
`stride-application-junit-jupiter`: see [testing.md](testing.md). The example parses the body with Jackson.

```java
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import io.descoped.stride.application.config.ApplicationConfiguration;
import io.descoped.stride.application.config.Resource;
import io.descoped.stride.application.config.Resources;
import io.descoped.stride.application.openapi.ApplicationOpenApiResource;
import io.descoped.stride.application.test.server.TestApplication;
import io.descoped.stride.application.test.server.TestClient;
import org.junit.jupiter.api.Test;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;

class OpenApiTest {

    @Test
    void servesTheDocument() throws Exception {
        var configuration = ApplicationConfiguration.builder()
                .testDefaults()
                .overrideProperty("application.alias", "petstore")
                .overrideProperty("application.version", "1.2.3")
                .resources(Resources.builder()
                        .resource(Resource.builder("pets")
                                .clazz(PetResource.class))
                        .resource(Resource.builder("openapi")
                                .clazz(ApplicationOpenApiResource.class)));

        try (var application = new TestApplication.Builder()
                .configuration(configuration)
                .build()) {
            application.start();

            String body = TestClient.create(application)
                    .get("/openapi.json")
                    .expect200Ok()
                    .body();
            JsonNode document = new ObjectMapper().readTree(body);

            assertEquals("petstore API", document.at("/info/title").asText());
            assertEquals("1.2.3", document.at("/info/version").asText());
            assertTrue(document.path("paths").has("/pets/{name}"), body);
        }
    }
}
```

## Reference

### Classes

Both are in the package `io.descoped.stride.application.openapi`.

| Class | Role |
|---|---|
| `ApplicationOpenApiResource` | The JAX-RS resource at `/openapi`. Register this one. |
| `ApplicationOpenApiSpecFilter` | Turns a single security requirement named `none` into "no security". Used by the resource; you do not register it. Its constant `NO_AUTHENTICATION` is that name, for `@SecurityRequirement`. |

### Configuration keys

The module declares no keys of its own. It reads these, which the [config module](config.md) declares:

| Key | Default | Effect on the document |
|---|---|---|
| `application.alias` | `default` | The title is this value followed by ` API`. |
| `application.version` | `unknown` | The version. |
| `application.url` | empty | When set, the one server entry. When empty, no server entry. |
| `services.jersey.server.config.mediaTypes.json` | `application/json` | Makes `/openapi.json` answer with JSON. |
| `services.jersey.server.config.mediaTypes.yaml` | `application/yaml` | Makes `/openapi.yaml` answer with YAML. |

The bearer scheme depends on a key of the [security module](security.md):

| Key | Default | Effect on the document |
|---|---|---|
| `filters.security.enabled` | `${security.enabled}`, which is `false` | When `true`, the bearer scheme is declared. |

### What the document contains

| Element | Present when | Value |
|---|---|---|
| `info.title` | Always | `application.alias` followed by ` API` |
| `info.version` | Always | `application.version` |
| `paths` | Always | The JAX-RS resources registered with Stride, as classes or as instances, without `/openapi` |
| `servers` | `application.url` is set | One entry with that URL |
| `components.securitySchemes.bearerAuth` | A filter named `security` is in force | `http`, `bearer`, `JWT` |
| `security` | A filter named `security` is in force | A requirement for `bearerAuth` |
