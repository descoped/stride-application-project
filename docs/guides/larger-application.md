---
title: Structure a larger application
description: Split an application into features, wire them in one place, open a pool at a run level, and test each feature on a real server.
order: 5
---

# Structure a larger application

The [sample application](../modules/sample.md) is one resource, one class of logic and one configuration key in
one package. An application that grows gets more resources, objects that several of them share, something that
must be opened before the first request and closed after the last, such as a connection pool, and many more
tests.

Stride does not impose a structure, and none needs a framework. This guide uses what Stride already has:
`Components` for the objects you build, declared keys for configuration, run levels for a lifecycle, and
`StrideExtension` for tests. The example is a shop with two features: a catalog of prices, and orders that are
priced from the catalog and go through a connection pool.

## 1. Put each feature in its own package

```text
src/main/java/com/example/shop/
    ShopApplication.java       configuration, wiring, main
    catalog/
        Catalog.java           logic
        CatalogResource.java   REST resource
        CatalogFeature.java    wires the feature
    orders/
        Orders.java
        OrderResource.java
        OrdersFeature.java
    db/
        ConnectionPool.java    stands in for the pool you choose
        PoolLifecycle.java     opens and closes it
src/main/resources/
    application.properties
    META-INF/stride/defaults.properties
src/test/java/com/example/shop/
    catalog/CatalogTest.java
    orders/OrdersTest.java
    db/PoolLifecycleTest.java
```

A feature holds its resource, its logic and the method that wires them. A change to orders stays in `orders`,
and the method's arguments show what the feature needs from the rest of the application.

Make public only what other packages use. Jersey calls the resource's methods, so a resource class must be
public; its constructor can stay package-private. `Orders` is package-private. `Catalog` is public because
orders use it. The logic knows nothing about Stride or HTTP, as in [Get started](../getting-started.md).

## 2. Declare each feature's keys

The application has one `META-INF/stride/defaults.properties`. Give each feature its own prefix in it:

```properties
# The application's own keys, one prefix for each feature
catalog.currency=NOK
orders.maxQuantity=10
db.pool.size=10
```

Every key a feature reads is declared here with its default. A declared key can be overridden by environment
variable (`ORDERS_MAXQUANTITY=5`) or system property; a key that is not declared cannot be set from outside, so
a misspelled variable has no effect. A feature reads only its own prefix, with `requireString` or
`requireInt` and no fallback in code. See [Configuration](../modules/config.md) for the layers, and the
[configuration keys](../configuration-keys.md) Stride declares itself.

## 3. Give each feature a components method

A feature's `components(..)` builds its objects from the configuration and adds them to a
`Components.Builder`. What it needs from elsewhere, it takes as arguments. What other features need from it, it
returns.

```java
public final class CatalogFeature {

    private CatalogFeature() {
    }

    /**
     * Adds the catalog to the components and returns it for the
     * features that use it.
     */
    public static Catalog components(ApplicationConfiguration configuration,
                                     Components.Builder components) {
        var catalog = new Catalog(
                configuration.requireString("catalog.currency"));
        components.resource(new CatalogResource(catalog));
        return catalog;
    }
}
```

```java
public final class OrdersFeature {

    private OrdersFeature() {
    }

    /** Adds the orders to the components. */
    public static void components(ApplicationConfiguration configuration,
                                  ConnectionPool pool, Catalog catalog,
                                  Components.Builder components) {
        var orders = new Orders(pool, catalog,
                configuration.requireInt("orders.maxQuantity"));
        components.resource(new OrderResource(orders));
    }
}
```

## 4. Wire the features in one place

```java
public final class ShopApplication {

    private ShopApplication() {
    }

    public static ApplicationConfiguration.Builder configuration() {
        return ApplicationConfiguration.builder()
                .defaults()
                .services(Services.builder()
                        .service(Service.builder("db.pool")
                                .clazz(PoolLifecycle.class)
                                .runLevel(5)));
    }

    public static Components components(
            ApplicationConfiguration configuration) {
        var pool = new ConnectionPool(
                configuration.requireInt("db.pool.size"));
        var components = Components.builder()
                .service(ConnectionPool.class, pool);
        Catalog catalog = CatalogFeature.components(configuration,
                components);
        OrdersFeature.components(configuration, pool, catalog,
                components);
        return components.build();
    }

    public static void main(String[] args) {
        ApplicationConfiguration configuration = configuration().build();
        var application = StrideApplication.create(configuration,
                components(configuration));
        Runtime.getRuntime().addShutdownHook(
                new Thread(application::close, "shutdown"));
        application.start();
    }
}
```

`components(..)` is where the features meet. Read from top to bottom, it is the object graph: the pool, the
catalog, then the orders, which use both. Nothing is looked up by type or name, so a missing collaborator is a
compile error, not a startup error. A new feature adds one line here.

`configuration()` and `components(..)` are public because the tests in the feature packages call them.

`ApplicationConfiguration.Builder` holds one `Services.Builder`: a second call to `services(..)` replaces the
first. Declare all of the application's services here, in one `Services.builder()`.

## 5. Open the pool at a run level

Stride never creates or closes an object handed in through `Components`. A pool must still be opened before the
first request and closed after the last. Run levels give that order: services up to run level 9 start before the
web server is assembled at 10 and before the listener opens at 11, and they stop in the reverse order. See
[run levels](../modules/core.md#run-levels) in the runtime reference.

`ConnectionPool` is a stand-in. Use the pool you choose in its place; Stride brings none.

```java
/**
 * Stands in for the connection pool the application chooses.
 */
public final class ConnectionPool {

    private final int size;
    private volatile boolean open;

    public ConnectionPool(int size) {
        this.size = size;
    }

    public void open() {
        // a real pool opens its connections here
        open = true;
    }

    public void close() {
        // a real pool closes its connections here
        open = false;
    }

    public boolean isOpen() {
        return open;
    }

    public int size() {
        return size;
    }

    public <T> T withConnection(Supplier<T> work) {
        if (!open) {
            throw new IllegalStateException("The pool is not open");
        }
        return work.get();
    }
}
```

```java
import jakarta.inject.Inject;
import org.glassfish.hk2.api.PreDestroy;

/**
 * Opens the pool at its run level and closes it when the
 * application stops.
 */
public class PoolLifecycle implements PreDestroy {

    private final ConnectionPool pool;

    @Inject
    public PoolLifecycle(ConnectionPool pool) {
        this.pool = pool;
        pool.open();
    }

    @Override
    public void preDestroy() {
        pool.close();
    }
}
```

`PoolLifecycle` is the service declared in step 4. Stride creates it at run level 5 and injects the pool that
`components(..)` offered with `service(ConnectionPool.class, pool)`. That is the only injection in the
application. The pool itself is built with `new` and handed in, so the features get it through their
constructors.

On `close()` the listener stops first, and requests that are running get
`services.jetty.server.config.stopTimeout` to finish. Then the web server stops, HK2 calls `preDestroy()` at
run level 5, and the pool closes. If `open()` throws, `start()` throws and the listener never opens.

The pool could be opened in `main` and closed after `close()` instead. Then every test that starts the
application must do the same. Tied to a run level, `start()` and `close()` do it wherever the application runs.
The rules for a class named with a run level, and the full start and stop order, are in
[Wire an application](wiring.md).

## 6. Test each feature on the started application

```java
class OrdersTest {

    @RegisterExtension
    static final StrideExtension stride = StrideExtension.builder()
            .configuration(() -> ShopApplication.configuration()
                    .overrideProperty("orders.maxQuantity", "3"))
            .components(ShopApplication::components)
            .build();

    @BeforeAll
    static void stockTea(TestClient client) {
        client.send("PUT", "/catalog/tea",
                        HttpRequest.BodyPublishers.ofString("{\"price\":30}"),
                        HttpResponse.BodyHandlers.ofString(),
                        "Content-Type", "application/json")
                .expect200Ok();
    }

    @Test
    void anOrderIsPricedFromTheCatalog(TestClient client) {
        String order = post(client, "{\"sku\":\"tea\",\"quantity\":2}")
                .expect201Created()
                .body();

        assertTrue(order.endsWith(
                "\"sku\":\"tea\",\"quantity\":2,\"total\":60}"), order);
    }

    @Test
    void moreThanTheConfiguredQuantityIsRefused(TestClient client) {
        post(client, "{\"sku\":\"tea\",\"quantity\":4}")
                .expect400BadRequest();
    }

    private static ResponseHelper<String> post(TestClient client,
                                               String json) {
        return client.postJson("/orders",
                HttpRequest.BodyPublishers.ofString(json),
                HttpResponse.BodyHandlers.ofString());
    }
}
```

- The test runs the application's own configuration and wiring, pool and run level included, on a free port.
- The extension is in a `static` field, so one application serves every test of the class and is stopped when
  the class is done. `@BeforeAll` gets the client too, and puts the item in the catalog once.
- The tests of a class share that application and its state. Write each test so that it does not depend on what
  another left behind: the order test checks the total, not the order id.
- `overrideProperty` sets a key for this class only. It is the highest configuration layer and wins over the
  defaults, the files and the environment.
- `CatalogTest` does the same for the catalog with its own override. Each class starts its own application, so
  the classes share no state.

The pool's lifecycle gets a test of its own:

```java
class PoolLifecycleTest {

    @Test
    void thePoolOpensBeforeTheWebServerAndClosesWithTheApplication() {
        var application = new TestApplication.Builder()
                .configuration(ShopApplication.configuration())
                .components(ShopApplication::components)
                .build();
        ConnectionPool pool;
        try (application) {
            application.activate();
            pool = application.getServiceLocator()
                    .getService(ConnectionPool.class);

            assertTrue(pool.isOpen());
            assertEquals(-1, application.getLocalPort());
        }
        assertFalse(pool.isOpen());
    }
}
```

`activate()` stops at run level 9. The pool is open, and there is no web server yet, so the port is -1.

## What to check

- `mvn verify` runs every feature test against a real server.
- Every key a feature reads is declared in `META-INF/stride/defaults.properties`. An undeclared key fails when it
  is read: `requireInt` and `requireString` throw an `IllegalStateException` that names it.
- No feature package reads another feature's keys or creates another feature's objects.
- `ShopApplication.components(..)` is the only caller of the features' `components(..)` methods.
- Every resource class is public. Jersey answers 500 to requests for a resource class that is not.
- All services are declared in one `Services.builder()`.

## Reference

- [The runtime](../modules/core.md): run levels, services, `PreDestroy`, threads and graceful stop.
- [Lifecycle and components](../modules/api.md): `Components`, and `activate()`, `start()` and `close()`.
- [Configuration](../modules/config.md): layers, declared keys, environment variables and `Service.builder`.
- [Testing](../modules/testing.md): `StrideExtension`, one application per class or per test, `TestClient`.
- [Wire an application](wiring.md): pass objects by hand or let HK2 inject them, and services with a lifecycle.
- [Run in production](run-in-production.md): port, shutdown and logging in a deployment.
- [Errors and JSON](errors-and-json.md): the body of error responses such as the 400 here.
