---
title: Protect an API with OAuth 2.1
description: Make a Stride application an OAuth 2.1 resource server that accepts only JWT access tokens from your authorization server.
order: 3
---

# Protect an API with OAuth 2.1

An API often must answer only callers that hold an access token from the organisation's authorization server. In
OAuth 2.1 terms the application is then a resource server. It does not log anyone in and does not issue tokens; it
checks the token on each request and rejects the request when the token is missing or invalid.

`stride-application-security` does that check. It works with any authorization server that publishes its metadata
at the RFC 8414 or OpenID Connect Discovery location and signs JWT access tokens with an asymmetric key. The module
reads the issuer's public keys at startup and keeps them in a cache, so it validates a token locally, without a call
to the authorization server for each request.

This guide protects a small orders API, uses the caller in a resource, publishes the metadata a client needs to find
the authorization server, and tests all of it without a real issuer. It assumes the project from
[Get started](../getting-started.md).

## 1. Add the module

```xml
<dependency>
    <groupId>io.descoped.stride.application</groupId>
    <artifactId>stride-application-security</artifactId>
    <version>0.1.1</version>
</dependency>
```

The module adds one library, Nimbus JOSE+JWT. It is off until `security.enabled` is true.

## 2. Set the keys

Put the settings in `src/main/resources/application.properties`:

```properties
application.alias=orders
services.jetty.server.config.port=8080

security.enabled=true
security.issuer=https://login.example.com/realms/shop
security.audiences=https://api.example.com/orders
security.required-scopes=orders:read
security.public-paths=/ping
security.resource=https://api.example.com/orders
```

| Key | What to put there |
|---|---|
| `security.issuer` | The issuer identifier of your authorization server (RFC 8414 section 2): the exact https URL it writes in the `iss` claim. |
| `security.audiences` | The identifiers of this API, comma separated. A token is accepted only when its `aud` holds one of them. |
| `security.required-scopes` | Scopes every request needs, space separated (OAuth 2.1 section 1.4.1). Empty by default. |
| `security.public-paths` | Exact paths that need no token, comma separated. Empty by default. |
| `security.resource` | This API's resource identifier (RFC 9728 section 1.2). Empty by default: no metadata is published. |

The module declares the other keys with defaults that fit an authorization server following the JWT profile for
access tokens (RFC 9068): `security.algorithms=RS256`, `security.token-type=at+jwt`, `security.scope-claim=scope`,
`security.roles-claim=roles`, `security.realm=${application.alias}` and `security.clock-skew-seconds=30`. Change
`security.algorithms` when the issuer signs with another algorithm, for example `ES256`. Only asymmetric RSA and
EC algorithms are accepted. Every key and its default is in the [configuration keys](../configuration-keys.md).

No code is needed for the check itself. With `security.enabled=true` Stride creates the filter
`BearerAuthenticationFilter` on every path (`/*`), the health check `/ping` included. That is why `/ping` is listed
as public: a load balancer has no token. A public path is matched exactly; `/ping` does not open `/ping/child`.

At startup the filter reads the issuer's metadata to find its keys (RFC 8414 section 5): first
`https://login.example.com/.well-known/oauth-authorization-server/realms/shop` (RFC 8414 section 3.1), then
`https://login.example.com/realms/shop/.well-known/openid-configuration` (OpenID Connect Discovery 1.0 section 4).
A document counts only when its `issuer` is identical to `security.issuer`, character for character (RFC 8414
section 3.3). Then it fetches the keys from the document's `jwks_uri`. When any of this fails, `start()` throws and
no port is opened. The application refuses to run rather than run without a way to check tokens.

Each key can be overridden from the environment, for example `SECURITY_ISSUER` and `SECURITY_AUDIENCES`, so the
same build runs against the issuer of each environment. See [Run in production](run-in-production.md).

## 3. Know what a valid token is

The token is read from the `Authorization` header only, as `Bearer <token>` (OAuth 2.1 section 5.1.1). A token in
the query string is ignored (OAuth 2.1 section 5.1), and the form body method (section 5.1.2) is not supported.
OAuth 2.1 section 5 takes over the bearer token rules of RFC 6750.

The token is a signed JWT, and it is accepted when:

- its signature verifies with one of the issuer's keys, using an algorithm in `security.algorithms`;
- its `typ` header is `at+jwt` or `application/at+jwt` (RFC 9068 section 4). This keeps an OpenID Connect ID token
  from passing as an access token;
- it carries `iss`, `exp`, `aud`, `sub`, `client_id`, `iat` and `jti` (RFC 9068 section 2.2);
- `iss` equals `security.issuer`, `aud` holds one of `security.audiences`, `exp` has not passed, `iat` is not
  in the future, nor `nbf` when present, and `sub` is not blank. `security.clock-skew-seconds` is the tolerance
  for the times;
- it is at most 16384 characters long.

If your authorization server does not issue tokens of this profile, for example with `typ` set to `JWT`, its
tokens fail these checks. Set `security.token-type=JWT`: the `typ` header must then be `JWT`, and `client_id` and
`jti` are not required. Only the audience then tells an access token from an ID token, so give this API an audience
of its own.

A request that fails is answered with a `Bearer` challenge in `WWW-Authenticate` (OAuth 2.1 section 5.3.1), with
`Cache-Control: no-store` and an empty body, and never reaches a resource:

| Request | Status | Error code (OAuth 2.1 section 5.3.2) |
|---|---|---|
| No token, or another scheme such as `Basic` | 401 | none |
| A token that is invalid or expired | 401 | `invalid_token` |
| A valid token without a required scope | 403 | `insufficient_scope` |
| A malformed header, or two `Authorization` headers | 400 | `invalid_request` |

Every failed token check is `invalid_token` (RFC 9068 section 4). The `error_description` names expiry and no
other reason, so the caller learns nothing about the checks. The full list of challenges is in the
[security module](../modules/security.md).

## 4. Use the caller in a resource

For a request that passed, the filter sets the request's principal. A resource reads it from the JAX-RS
`SecurityContext`. `src/main/java/com/example/orders/OrderResource.java`:

```java
package com.example.orders;

import io.descoped.stride.application.security.TokenPrincipal;
import jakarta.annotation.security.RolesAllowed;
import jakarta.ws.rs.GET;
import jakarta.ws.rs.Path;
import jakarta.ws.rs.Produces;
import jakarta.ws.rs.core.Context;
import jakarta.ws.rs.core.MediaType;
import jakarta.ws.rs.core.SecurityContext;

@Path("/orders")
@Produces(MediaType.TEXT_PLAIN)
public final class OrderResource {

    @GET
    public String list(@Context SecurityContext security) {
        var caller = (TokenPrincipal) security.getUserPrincipal();
        var mayWrite = caller.scopes().contains("orders:write");
        return "orders of " + caller.getName()
                + (mayWrite ? ", may write" : ", read only");
    }

    @GET
    @Path("report")
    @RolesAllowed("admin")
    public String report(@Context SecurityContext security) {
        return "report for " + security.getUserPrincipal().getName();
    }
}
```

- The principal is a `TokenPrincipal`: the subject (`sub`, also `getName()`), the scopes and the roles. The token
  itself and its other claims are not kept.
- The scopes come from the claim named by `security.scope-claim` (RFC 9068 section 2.2.3), the roles from the claim
  named by `security.roles-claim` (RFC 9068 section 2.2.3.1). Each must be a top-level claim holding a string of
  values separated by spaces (RFC 8693 section 4.2) or a JSON array of strings. A missing claim means none. Any
  other shape, such as an object, makes the token invalid; claims inside an object are not read.
- `isUserInRole(role)` and `@RolesAllowed` use those roles. Core registers Jersey's `RolesAllowedDynamicFeature`,
  so a caller without the role gets 403 from Jersey. That 403 carries no `WWW-Authenticate` challenge, unlike the
  filter's `insufficient_scope`.
- `@RolesAllowed` checks roles, not scopes. Check a scope for all requests with `security.required-scopes`, or in
  the resource from `TokenPrincipal.scopes()`, as `list` does.

The application is wired as in [Get started](../getting-started.md), with one change: `components` returns the
builder, not the built `Components`, so the test below can add to it. `main` calls
`components(configuration).build()`.

```java
static Components.Builder components(
        ApplicationConfiguration configuration) {
    return Components.builder()
            .resource(new OrderResource());
}
```

## 5. Publish protected resource metadata

A client that gets a 401 needs to know which authorization server to ask for a token. Protected resource metadata
(RFC 9728) tells it. With `security.resource` set, the module serves the document without a token at
`/.well-known/oauth-protected-resource` followed by the identifier's path (RFC 9728 section 3.1), here
`/.well-known/oauth-protected-resource/orders`:

```json
{
  "resource": "https://api.example.com/orders",
  "authorization_servers": ["https://login.example.com/realms/shop"],
  "scopes_supported": ["orders:read"],
  "bearer_methods_supported": ["header"]
}
```

Every challenge then names the document in a `resource_metadata` attribute (RFC 9728 section 5.1). A request
without a token gets `WWW-Authenticate: Bearer realm="orders",
resource_metadata="https://api.example.com/.well-known/oauth-protected-resource/orders"`.

A client uses the document only when `resource` is identical to the identifier it started from (RFC 9728 section
3.3), so set `security.resource` to the exact URL clients use. The URL in the challenge does not contain the
application's context path; with a context path other than `/`, the proxy in front must route the well-known URL
to the application.

## 6. Test it without a real issuer

The filter Stride creates from the configuration fetches the issuer's keys over https at startup, so a test that
relies on it needs a reachable authorization server. A filter handed in under the name `security` takes its
place. The test therefore hands in the real `BearerAuthenticationFilter`, built from the same configuration, with
a verifier from `JwtTokenVerifier.withKeys` that holds the public half of a key the test generates. The test
signs its own tokens with the private half. The token checks, challenges, metadata and `@RolesAllowed` all run as
in production; only the source of the keys differs. The [sample application](../modules/sample.md)'s `SecuredGreetingApplicationTest` does the same.

`src/test/java/com/example/orders/OrderApplicationTest.java`:

```java
package com.example.orders;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.nimbusds.jose.JOSEException;
import com.nimbusds.jose.JOSEObjectType;
import com.nimbusds.jose.JWSAlgorithm;
import com.nimbusds.jose.JWSHeader;
import com.nimbusds.jose.crypto.RSASSASigner;
import com.nimbusds.jose.jwk.JWKSet;
import com.nimbusds.jose.jwk.RSAKey;
import com.nimbusds.jose.jwk.gen.RSAKeyGenerator;
import com.nimbusds.jose.jwk.source.ImmutableJWKSet;
import com.nimbusds.jwt.JWTClaimsSet;
import com.nimbusds.jwt.SignedJWT;
import io.descoped.stride.application.security.BearerAuthenticationFilter;
import io.descoped.stride.application.security.JwtTokenVerifier;
import io.descoped.stride.application.security.SecurityConfiguration;
import io.descoped.stride.application.test.server.StrideExtension;
import io.descoped.stride.application.test.server.TestClient;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.RegisterExtension;

import java.time.Instant;
import java.util.Date;
import java.util.List;
import java.util.UUID;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;

class OrderApplicationTest {

    static final String ISSUER = "https://login.example.com/realms/shop";
    static final String AUDIENCE = "https://api.example.com/orders";
    static final String METADATA =
            "/.well-known/oauth-protected-resource/orders";
    static final RSAKey KEY = key();

    @RegisterExtension
    static final StrideExtension stride = StrideExtension.builder()
            .configuration(OrderApplication::configuration)
            .components(configuration -> {
                var settings = SecurityConfiguration.from(configuration);
                // the public half only; the issuer is never contacted
                var keys = new ImmutableJWKSet<>(
                        new JWKSet(KEY.toPublicJWK()));
                var verifier = JwtTokenVerifier.withKeys(settings, keys);
                var filter = new BearerAuthenticationFilter(
                        settings, verifier);
                return OrderApplication.components(configuration)
                        .filter("security", filter)
                        .build();
            })
            .build();

    private static RSAKey key() {
        try {
            return new RSAKeyGenerator(2048).keyID("test").generate();
        } catch (JOSEException e) {
            throw new IllegalStateException(e);
        }
    }

    /** An access token as the authorization server issues it (RFC 9068). */
    private static String token(String scope, String... roles)
            throws JOSEException {
        var now = Instant.now();
        var claims = new JWTClaimsSet.Builder()
                .issuer(ISSUER)
                .audience(AUDIENCE)
                .subject("alice")
                .issueTime(Date.from(now))
                .expirationTime(Date.from(now.plusSeconds(300)))
                .claim("client_id", "orders-web")
                .jwtID(UUID.randomUUID().toString())
                .claim("scope", scope)
                .claim("roles", List.of(roles))
                .build();
        var header = new JWSHeader.Builder(JWSAlgorithm.RS256)
                .keyID(KEY.getKeyID())
                .type(new JOSEObjectType("at+jwt"))
                .build();
        var jwt = new SignedJWT(header, claims);
        jwt.sign(new RSASSASigner(KEY));
        return "Bearer " + jwt.serialize();
    }

    @Test
    void aValidTokenReachesTheResource(TestClient client) throws Exception {
        var body = client.get("/orders",
                        "Authorization", token("orders:read"))
                .expect200Ok()
                .body();
        assertEquals("orders of alice, read only", body);
    }

    @Test
    void aRequestWithoutATokenIsChallenged(TestClient client) {
        var response = client.get("/orders").response();

        assertEquals(401, response.statusCode());
        var challenge = response.headers()
                .firstValue("WWW-Authenticate")
                .orElseThrow();
        assertEquals("Bearer realm=\"orders\", resource_metadata="
                + "\"https://api.example.com" + METADATA + "\"", challenge);
    }

    @Test
    void aTokenWithoutTheRequiredScopeIsForbidden(TestClient client)
            throws Exception {
        var response = client.get("/orders",
                        "Authorization", token("orders:write"))
                .response();

        assertEquals(403, response.statusCode());
        var challenge = response.headers()
                .firstValue("WWW-Authenticate")
                .orElseThrow();
        assertTrue(challenge.contains("error=\"insufficient_scope\""));
        assertTrue(challenge.contains("scope=\"orders:read\""));
    }

    @Test
    void theRolesClaimDecidesRolesAllowed(TestClient client)
            throws Exception {
        var reader = client.get("/orders/report",
                        "Authorization", token("orders:read", "reader"))
                .response();
        assertEquals(403, reader.statusCode());
        // Jersey denies the role, not the filter: there is no challenge
        assertTrue(reader.headers().firstValue("WWW-Authenticate").isEmpty());

        var body = client.get("/orders/report",
                        "Authorization", token("orders:read", "admin"))
                .expect200Ok()
                .body();
        assertEquals("report for alice", body);
    }

    @Test
    void theMetadataNeedsNoToken(TestClient client) throws Exception {
        var response = client.get(METADATA).expect200Ok().response();

        assertEquals("application/json", response.headers()
                .firstValue("Content-Type").orElseThrow());
        var metadata = new ObjectMapper().readTree(response.body());
        assertEquals(AUDIENCE, metadata.path("resource").asText());
        assertEquals(ISSUER,
                metadata.path("authorization_servers").path(0).asText());
        assertEquals("orders:read",
                metadata.path("scopes_supported").path(0).asText());
        assertEquals("header",
                metadata.path("bearer_methods_supported").path(0).asText());
    }

    @Test
    void aPublicPathNeedsNoToken(TestClient client) {
        client.get("/ping").expect200Ok();
    }
}
```

The configuration is the application's own, `application.properties` included, so the issuer, audience, scopes,
public paths and resource the test checks are the ones production uses. The test starts a real server and sends
real requests; see [Testing](../modules/testing.md) for `StrideExtension` and `TestClient`.

## What to check

- `mvn verify` passes: the test above proves the token check, the challenges, the roles and the metadata.
- In each environment the application starts. If it stops with `No usable authorization server metadata for
  issuer`, compare `security.issuer` with the `issuer` value in the server's metadata: they must be identical,
  trailing slash included.
- With a real token, `curl -i -H "Authorization: Bearer $TOKEN" https://api.example.com/orders` answers 200.
  A 401 with `invalid_token` can mean, among other causes, a wrong `aud`, a `typ` other than `at+jwt` (see
  `security.token-type`) or an algorithm not in `security.algorithms`. Decode the token's header and claims to see
  which.
- `curl -i https://api.example.com/.well-known/oauth-protected-resource/orders` answers 200 with the document.

## Read next

- [Authentication (security)](../modules/security.md): every key, challenge, startup error and class of the module.
- [Wiring](wiring.md): hand Stride your own objects, as the test does with the filter.
- [Testing](../modules/testing.md): the test library.
- [Runtime (core)](../modules/core.md): filters and their order; the security filter runs after CORS.
