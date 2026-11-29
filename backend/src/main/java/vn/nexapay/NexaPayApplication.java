package vn.nexapay;

import java.time.Clock;
import java.util.Map;
import org.flywaydb.core.Flyway;
import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;
import org.springframework.context.annotation.Bean;
import org.springframework.scheduling.annotation.EnableScheduling;

@SpringBootApplication
@EnableScheduling
public class NexaPayApplication {
  public static void main(String[] args) {
    if (migrateOnly(System.getenv())) return;
    SpringApplication.run(NexaPayApplication.class, args);
  }

  // The one-shot deployment job runs Flyway without constructing an HTTP server,
  // session/auth beans or the application's datasource. Runtime gets only app credentials.
  static boolean migrateOnly(Map<String, String> environment) {
    if (!"true".equals(environment.get("NEXAPAY_MIGRATE_ONLY"))) return false;
    String url = required(environment, "DB_URL"),
        password = required(environment, "DB_OWNER_PASSWORD");
    String owner = environment.getOrDefault("DB_OWNER_USER", "nexapay_owner");
    if (owner.isBlank()) throw new IllegalStateException("DB_OWNER_USER must be configured");
    Flyway.configure().dataSource(url, owner, password).load().migrate();
    return true;
  }

  private static String required(Map<String, String> environment, String name) {
    String value = environment.get(name);
    if (value == null || value.isBlank())
      throw new IllegalStateException(name + " must be configured");
    return value;
  }

  @Bean
  Clock clock() {
    return Clock.systemUTC();
  }
}
