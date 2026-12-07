package vn.nexapay.identity;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.security.SecureRandom;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Base64;
import java.util.HexFormat;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import java.util.regex.Pattern;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import vn.nexapay.audit.AuditService;
import vn.nexapay.merchant.MerchantService;
import vn.nexapay.shared.ActorPrincipal;

@Service
class MobileSessionService {
  private static final String ACCESS_PREFIX = "nxm_at_";
  private static final String REFRESH_PREFIX = "nxm_rt_";
  private static final Pattern ACCESS = Pattern.compile(ACCESS_PREFIX + "[A-Za-z0-9_-]{43}");
  static final String REFRESH_FORMAT = REFRESH_PREFIX + "[A-Za-z0-9_-]{43}";
  private static final Duration ACCESS_LIFETIME = Duration.ofMinutes(15);
  private static final Duration IDLE_LIFETIME = Duration.ofMinutes(30);
  private static final Duration ABSOLUTE_LIFETIME = Duration.ofHours(8);

  record Tokens(
      String accessToken,
      String refreshToken,
      Instant accessExpiresAt,
      Instant absoluteExpiresAt,
      AuthController.Session session) {
    @Override
    public String toString() {
      return "MobileTokens[redacted]";
    }
  }

  record Access(
      ActorPrincipal principal, UUID family, Instant authenticatedAt, Instant absoluteExpiresAt) {}

  record Refresh(Tokens tokens, String error) {}

  private final MobileSessionRepository sessions;
  private final UserRepository users;
  private final MerchantService merchants;
  private final AuditService audit;
  private final Clock clock;
  private final SecureRandom random = new SecureRandom();

  MobileSessionService(
      MobileSessionRepository sessions,
      UserRepository users,
      MerchantService merchants,
      AuditService audit,
      Clock clock) {
    this.sessions = sessions;
    this.users = users;
    this.merchants = merchants;
    this.audit = audit;
    this.clock = clock;
  }

  @Transactional
  public Tokens login(ActorPrincipal actor, String device, String platform, String correlation) {
    UUID family = UUID.randomUUID();
    Instant now = clock.instant();
    Tokens pair =
        issue(actor, family, family, device, platform, now, now, now.plus(ABSOLUTE_LIFETIME));
    audit.record(actor.id(), "MOBILE_LOGIN", family, correlation);
    return pair;
  }

  @Transactional
  public Optional<Access> authenticate(String token) {
    if (!ACCESS.matcher(token).matches()) return Optional.empty();
    Instant now = clock.instant();
    return sessions
        .authenticate(hash(token), now, now.plus(IDLE_LIFETIME))
        .flatMap(
            session ->
                actor(session.userId())
                    .map(
                        user ->
                            new Access(
                                user,
                                session.family(),
                                session.absoluteExpiresAt().minus(ABSOLUTE_LIFETIME),
                                session.absoluteExpiresAt())));
  }

  @Transactional
  public Refresh refresh(String refreshHash, String correlation) {
    UUID family = sessions.familyByRefresh(refreshHash).orElse(null);
    if (family == null) return new Refresh(null, "SESSION_EXPIRED");
    Instant started = sessions.lockFamily(family);
    MobileSessionRepository.Session current = sessions.lockRefresh(refreshHash);
    Instant now = clock.instant();
    if (current.revoked()) return new Refresh(null, "SESSION_REVOKED");
    if (!now.isBefore(current.absoluteExpiresAt())) return new Refresh(null, "SESSION_EXPIRED");
    if (current.rotated()) {
      sessions.revoke(family, now, "REUSE_DETECTED");
      audit.record(current.userId(), "MOBILE_TOKEN_REUSE_DETECTED", family, correlation);
      return new Refresh(null, "SESSION_REVOKED");
    }
    if (!now.isBefore(current.refreshExpiresAt())) return new Refresh(null, "SESSION_EXPIRED");
    ActorPrincipal actor = actor(current.userId()).orElse(null);
    if (actor == null) return new Refresh(null, "SESSION_EXPIRED");

    sessions.rotate(current.id(), now);
    var pair =
        issue(
            actor,
            UUID.randomUUID(),
            family,
            current.deviceLabel(),
            current.platform(),
            started,
            now,
            current.absoluteExpiresAt());
    audit.record(current.userId(), "MOBILE_TOKEN_REFRESH", family, correlation);
    return new Refresh(pair, null);
  }

  @Transactional
  public void logout(Access access, String correlation) {
    sessions.lockFamily(access.family());
    if (sessions.revoke(access.family(), clock.instant(), "LOGOUT") > 0) {
      audit.record(access.principal().id(), "MOBILE_LOGOUT", access.family(), correlation);
    }
  }

  AuthController.Session summary(ActorPrincipal actor, Instant started, Instant absoluteUntil) {
    UUID merchantId = merchants.membership(actor.id()).orElse(null);
    List<String> roles = new ArrayList<>(actor.roles());
    if (merchantId != null && !roles.contains("MERCHANT")) roles.add("MERCHANT");
    return new AuthController.Session(
        actor.id(), List.copyOf(roles), started, absoluteUntil, merchantId);
  }

  private Optional<ActorPrincipal> actor(UUID userId) {
    return users
        .findById(userId)
        .filter(UserEntity::active)
        .map(user -> new ActorPrincipal(user.id(), user.email(), "", user.roles(), true));
  }

  private Tokens issue(
      ActorPrincipal actor,
      UUID id,
      UUID family,
      String device,
      String platform,
      Instant started,
      Instant now,
      Instant absoluteUntil) {
    String access = token(ACCESS_PREFIX);
    String refresh = token(REFRESH_PREFIX);
    Instant accessUntil = earlier(now.plus(ACCESS_LIFETIME), absoluteUntil);
    Instant refreshUntil = earlier(now.plus(IDLE_LIFETIME), absoluteUntil);
    sessions.insert(
        id,
        actor.id(),
        family,
        hash(access),
        hash(refresh),
        device,
        platform,
        now,
        accessUntil,
        refreshUntil,
        absoluteUntil);
    return new Tokens(
        access, refresh, accessUntil, absoluteUntil, summary(actor, started, absoluteUntil));
  }

  private String token(String prefix) {
    byte[] bytes = new byte[32];
    random.nextBytes(bytes);
    return prefix + Base64.getUrlEncoder().withoutPadding().encodeToString(bytes);
  }

  private static Instant earlier(Instant left, Instant right) {
    return left.isBefore(right) ? left : right;
  }

  static String hash(String token) {
    try {
      return HexFormat.of()
          .formatHex(
              MessageDigest.getInstance("SHA-256").digest(token.getBytes(StandardCharsets.UTF_8)));
    } catch (NoSuchAlgorithmException e) {
      throw new IllegalStateException("SHA-256 unavailable", e);
    }
  }
}
