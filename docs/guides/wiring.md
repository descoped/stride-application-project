---
title: Wire an application
description: Give resources and services what they need, by hand or through HK2, and start and stop services in order.
order: 4
---

# Wire an application

The parts of an application need collaborators: a resource needs prices, a price list needs a database. Stride
gives two ways to connect them. You build the objects with `new` and hand them to Stride, or you name classes in
the configuration and Stride creates them with HK2 injection (HK2 is the injection library the runtime is built
on). Wiring by hand always works: an object Stride can create from its class can also be built with `new` and
handed in. Use HK2 when you want Stride to create an object, or to start and stop it at a run level.

The examples form one small shop on Stride 0.1.1: prices, a VAT rate, two resources that serve them, and a
service that receives deliveries on its own threads.

## Wire by hand

Your logic is plain classes that take what they need in their constructors:

```java
public record Prices(Map<String, Integer> byItem) {

    public int of(String item) {
        return byItem.getOrDefault(item, -1);
    }
}
```

```java
@Path("/prices")
public final class PriceResource {
    private final Prices prices;

    public PriceResource(Prices prices) {
        this.prices = prices;
    }

    @GET
    @Path("{item}")
    @Produces(MediaType.TEXT_PLAIN)
    public String price(@PathParam("item") String item) {
        return String.valueOf(prices.of(item));
    }
}
```

Build the graph in one method that takes the configuration, and hand the result to Stride in `Components`:

```java
static Components components(ApplicationConfiguration configuration) {
    var prices = new Prices(Map.of("tea", 30, "coffee", 40));
    var vat = new Rate(configuration.requireInt("shop.vat.percent"));
    return Components.builder()
            .resource(new PriceResource(prices))
            .service(Prices.class, prices)
            .service(Rate.class, "vat", vat)
            .build();
}
```

- `resource(..)`, `filter(name, ..)` and `servlet(name, ..)` register instances. Stride never creates or closes
  them.
- `service(..)` is needed only for the next section; objects wired by hand do not need it.
- `shop.vat.percent` is the application's own key, declared in its `META-INF/stride/defaults.properties`. See
  [the configuration keys](../configuration-keys.md).
- A method of its own lets the test run the same wiring as `main`; see [Check it](#check-it).

## Offer an instance to a class Stride creates

A resource can instead be named by its class. Jersey creates it and fills its `@Inject` constructor:

```java
@Path("/quotes")
public class QuoteResource {
    private final Prices prices;
    private final Rate vat;

    public record Quote(String item, int price) {
    }

    @Inject
    public QuoteResource(Prices prices, @Named("vat") Rate vat) {
        this.prices = prices;
        this.vat = vat;
    }

    @GET
    @Path("{item}")
    @Produces(MediaType.APPLICATION_JSON)
    public Quote quote(@PathParam("item") String item) {
        return new Quote(item, vat.applyTo(prices.of(item)));
    }
}
```

```java
.resources(Resources.builder()
        .resource(Resource.builder("quotes")
                .clazz(QuoteResource.class)))
```

`service(Prices.class, prices)` in `components(..)` offers the instance under the type `Prices`.
`service(Rate.class, "vat", vat)` offers it under a name as well, for the `@Named("vat")` parameter; use a name
when two instances share a type. Stride binds the instance as it is: it does not inject into it and does not
close it. The objects Stride offers itself, such as the `ApplicationConfiguration` and the `ObjectMapper`, are
listed in [the runtime](../modules/core.md#what-can-be-injected).

## Give a service a lifecycle

Some objects must start before requests arrive and be closed when the application stops: a pool, a consumer, a
background worker. Name such a class in the configuration with a run level, and Stride creates it once at that
level and tells it when the application stops:

```java
public class Deliveries implements PreDestroy {
    private final Prices prices;
    private final Map<String, Integer> stock = new ConcurrentHashMap<>();
    private final ExecutorService executor =
            Executors.newVirtualThreadPerTaskExecutor();

    @Inject
    public Deliveries(Prices prices) {
        this.prices = prices;
    }

    public Future<Integer> receive(String item, int amount) {
        if (prices.of(item) < 0) {
            throw new IllegalArgumentException("Unknown item: " + item);
        }
        return executor.submit(
                () -> stock.merge(item, amount, Integer::sum));
    }

    @Override
    public void preDestroy() {
        // waits for the deliveries that are running
        executor.close();
    }
}
```

```java
static ApplicationConfiguration.Builder configuration() {
    return ApplicationConfiguration.builder()
            .defaults()
            .services(Services.builder()
                    .service(Service.builder("deliveries")
                            .clazz(Deliveries.class)
                            .runLevel(5))
                    .service(Service.builder("announcer")
                            .clazz(Announcer.class)
                            .runLevel(12)))
            .resources(Resources.builder()
                    .resource(Resource.builder("quotes")
                            .clazz(QuoteResource.class)));
}
```

`PreDestroy` is `org.glassfish.hk2.api.PreDestroy`. Methods annotated with `jakarta.annotation.PostConstruct`
and `jakarta.annotation.PreDestroy` are called as well. Close in `preDestroy` what the service opened.

### Start and stop order

Stride starts services level by level, lowest first, and stops them in the reverse order. Services of one level
start at the same time, each on its own virtual thread, at most `services.hk2.threadcount` (default 20) at once.
When one service injects another, the one it injects is created first.

| Run level | Use it for |
|---|---|
| 1 to 9 | Services that must be up before the web server: anything a request uses. |
| 10 | Stride assembles the web server. Not for your services. |
| 11 | Stride opens the listener. Not for your services. |
| 12 and above | Services that need the listener open, for example to announce the address. |

Dependencies point down. A service can inject services of its own level or a lower one. A service at level 3 that
injects one at level 5 makes `start()` fail with `Service ... was started at level 3 but it has a run level of 5`.
A service at level 12 or above may inject the Jetty `Server`, which exists from level 10:

```java
public class Announcer {
    private static final Logger log =
            LoggerFactory.getLogger(Announcer.class);
    private final URI uri;

    @Inject
    public Announcer(Server server) {
        // run level 12: the listener is open, so the port is known
        uri = server.getURI();
        log.info("Listening at {}", uri);
    }

    public URI uri() {
        return uri;
    }
}
```

When the application stops, the services above 11 stop first, then the listener closes and running requests get
`services.jetty.server.config.stopTimeout` to finish, then the web server and the services below it stop. So a
service at level 1 to 9 is still there for the last request.

A class named this way must not carry a scope annotation such as `@Singleton`, nor HK2's `@Service`. It is bound
under its own class only, not under its interfaces. A service without a run level is created the first time
something asks for it. The details are in [the runtime](../modules/core.md#add-a-service).

### A resource created from its class cannot inject such a service

Jersey creates a resource from its class in its own HK2 locator, a child of the application's, and that locator
cannot create services that Stride creates from the configuration, with or without a run level. A `QuoteResource`
with an `@Inject Deliveries` parameter answers with 500, and the log says
`Could not find an active context for org.glassfish.hk2.runlevel.RunLevel`. Naming `Deliveries` as a constructor
argument with `Args` makes `start()` fail. A resource that needs such an object is wired by hand, as the next
section shows.

## Close what you wired yourself

The same `Deliveries` can be built with `new`. Stride does not close objects you hand in, so close them after
the application, when the last request has finished:

```java
public static void main(String[] args) {
    var configuration = ApplicationConfiguration.builder()
            .defaults()
            .build();
    var prices = new Prices(Map.of("tea", 30, "coffee", 40));
    var vat = new Rate(configuration.requireInt("shop.vat.percent"));
    var deliveries = new Deliveries(prices);
    var components = Components.builder()
            .resource(new PriceResource(prices))
            .resource(new QuoteResource(prices, vat))
            .resource(new DeliveryResource(deliveries))
            .build();
    var application = StrideApplication.create(configuration, components);
    var shutdown = new Thread(() -> {
        application.close(); // running requests finish first
        deliveries.preDestroy();
    }, "shutdown");
    Runtime.getRuntime().addShutdownHook(shutdown);
    application.start();
}
```

`DeliveryResource` is a resource like `PriceResource` that takes `Deliveries` in its constructor.
`QuoteResource` keeps its `@Inject` constructor, and `main` calls it like any other. Nothing here goes through
HK2. [Run in production](run-in-production.md) covers the shutdown hook and the stop timeout.

## Look up a service

`application.getServiceLocator()` returns the HK2 registry. Tests use it to reach a service:

```java
ServiceLocator locator = application.getServiceLocator();
Deliveries deliveries = locator.getService(Deliveries.class);
Rate vat = locator.getService(Rate.class, "vat");
```

- Look up after `activate()` or `start()`. Before that, `getService` returns `null`: the instances and services
  are added to the registry when the application first leaves run level 0.
- A service whose run level is above the current one cannot be created: after `activate()`, which stops at
  level 9, looking up a level-12 service throws with `was started at level 9 but it has a run level of 12`.
- An application wired by hand does not need the locator: it holds its objects already. Do not make an object
  reachable only through the locator; pass it to the constructors that need it.

## Two things that are not wiring

HK2 also discovers classes annotated with `org.jvnet.hk2.annotations.Service` from a file that an annotation
processor writes at compile time. Core's own services are found this way. Prefer naming your classes in the
configuration; [the runtime](../modules/core.md#let-hk2-discover-a-service) describes discovery.

`io.descoped.stride.application.spi.ApplicationInitializer` is how `StrideApplication.create` finds the runtime
through `ServiceLoader`. `stride-application-core` provides it. You implement it only to replace the runtime,
never to wire an application; see [the API](../modules/api.md#provide-a-runtime-applicationinitializer).

## Choose

| You want | Use |
|---|---|
| A resource, filter or servlet with collaborators | `new`, then `resource(..)`, `filter(..)` or `servlet(..)` |
| Stride or Jersey to create a class that needs your object | `service(type, instance)` and `@Inject` |
| Two instances of one type | `service(type, name, instance)` and `@Named` |
| An object started before requests and closed after them | `Service.builder(..)` with a run level |
| A resource that uses an object that must be closed | Build both by hand, close after `application.close()` |
| To reach an object from a test | `getServiceLocator().getService(..)` |

## Check it

Test the real wiring: the extension calls `configuration()` and `components(..)`, the same methods `main` uses.

```java
@RegisterExtension
static final StrideExtension stride = StrideExtension.builder()
        .configuration(ShopApplication::configuration)
        .components(ShopApplication::components)
        .build();

@Test
void aResourceCreatedFromItsClassGetsWhatWasOffered(
        TestClient client) {
    String body = client.get("/quotes/tea").expect200Ok().body();

    assertEquals("{\"item\":\"tea\",\"price\":37}", body);
}

@Test
void aServiceAtRunLevel12SeesTheListener(
        StrideApplication application) {
    ServiceLocator locator = application.getServiceLocator();
    Announcer announcer = locator.getService(Announcer.class);

    assertEquals(application.getLocalPort(),
            announcer.uri().getPort());
}
```

- A missing `service(..)` for an `@Inject` parameter of a resource is not found at `start()`: the request
  answers 500, and the log names the type with `UnsatisfiedDependencyException`. Request every resource that
  Jersey creates from its class at least once.
- A wrong run level fails `start()`, and with it the whole test class.
- A service you close yourself is not closed by Stride; assert that it is closed after your shutdown code ran.

## Reference

- [The runtime](../modules/core.md): run levels, services, what can be injected, stopping.
- [Lifecycle and components](../modules/api.md): `StrideApplication`, `Components`, looking up a service.
- [Configuration](../modules/config.md#declare-a-service): `Service`, `Resource` and the keys behind them.
- [Testing](../modules/testing.md): the extension and the test client.
- [Structure a larger application](larger-application.md): where the wiring goes as the application grows.
