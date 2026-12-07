package vn.nexapay.identity;

import jakarta.servlet.http.HttpServletRequest;
import jakarta.validation.Valid;
import jakarta.validation.constraints.Email;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;
import java.time.Clock;
import org.springframework.http.ResponseEntity;
import org.springframework.security.authentication.AuthenticationManager;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.AuthenticationException;
import org.springframework.web.bind.annotation.*;
import vn.nexapay.shared.ActorPrincipal;
import vn.nexapay.shared.ApiFailure;

@RestController
@RequestMapping("/api/v1/mobile/auth")
class MobileAuthController {
  record Login(
      @NotBlank @Email @Size(max = 254) String email,
      @NotBlank @Size(max = 128) String password,
      @NotBlank @Size(max = 120) String deviceLabel,
      @NotBlank @Pattern(regexp = "ANDROID|IOS") String platform) {
    Login {
      if (email != null) email = IdentityService.normalize(email);
      if (deviceLabel != null) deviceLabel = deviceLabel.strip();
    }

    @Override
    public String toString() {
      return "MobileLogin[redacted]";
    }
  }

  record Refresh(
      @NotBlank @Pattern(regexp = MobileSessionService.REFRESH_FORMAT) String refreshToken) {
    @Override
    public String toString() {
      return "MobileRefresh[redacted]";
    }
  }

  private final IdentityService identity;
  private final AuthenticationManager manager;
  private final LoginThrottle loginThrottle;
  private final LoginThrottle refreshThrottle;
  private final MobileSessionService sessions;

  MobileAuthController(
      IdentityService identity,
      AuthenticationManager manager,
      LoginThrottle loginThrottle,
      MobileSessionService sessions,
      Clock clock) {
    this.identity = identity;
    this.manager = manager;
    this.loginThrottle = loginThrottle;
    this.sessions = sessions;
    this.refreshThrottle = new LoginThrottle(clock);
  }

  @PostMapping("/register")
  ResponseEntity<RegistrationTransaction.Created> register(
      @Valid @RequestBody AuthController.Register body, HttpServletRequest request) {
    return ResponseEntity.status(201)
        .body(
            identity.register(
                body.email(), body.password(), body.displayName(), correlation(request)));
  }

  @PostMapping("/login")
  MobileSessionService.Tokens login(@Valid @RequestBody Login body, HttpServletRequest request) {
    var permit = acquire(loginThrottle, body.email(), request);
    Authentication authentication;
    boolean rejected = false;
    try {
      authentication =
          manager.authenticate(
              UsernamePasswordAuthenticationToken.unauthenticated(body.email(), body.password()));
    } catch (AuthenticationException | IllegalArgumentException e) {
      rejected = true;
      throw new ApiFailure(401, "INVALID_CREDENTIALS", "Incorrect email or password.");
    } finally {
      loginThrottle.complete(permit, !rejected);
    }
    return sessions.login(
        (ActorPrincipal) authentication.getPrincipal(),
        body.deviceLabel(),
        body.platform(),
        correlation(request));
  }

  @PostMapping("/refresh")
  MobileSessionService.Tokens refresh(
      @Valid @RequestBody Refresh body, HttpServletRequest request) {
    String hash = MobileSessionService.hash(body.refreshToken());
    var permit = acquire(refreshThrottle, hash, request);
    MobileSessionService.Refresh result;
    boolean rejected = false;
    try {
      result = sessions.refresh(hash, correlation(request));
      rejected = result.tokens() == null;
    } finally {
      refreshThrottle.complete(permit, !rejected);
    }
    if (rejected) {
      throw new ApiFailure(401, result.error(), "Please log in again.");
    }
    return result.tokens();
  }

  @GetMapping("/session")
  AuthController.Session session(Authentication authentication) {
    var access = (MobileSessionService.Access) authentication.getDetails();
    return sessions.summary(
        access.principal(), access.authenticatedAt(), access.absoluteExpiresAt());
  }

  @PostMapping("/logout")
  ResponseEntity<Void> logout(Authentication authentication, HttpServletRequest request) {
    sessions.logout(
        (MobileSessionService.Access) authentication.getDetails(), correlation(request));
    return ResponseEntity.noContent().build();
  }

  private static LoginThrottle.Permit acquire(
      LoginThrottle throttle, String subject, HttpServletRequest request) {
    try {
      return throttle.acquire(subject, request.getRemoteAddr());
    } catch (ApiFailure e) {
      throw new ApiFailure(429, "RATE_LIMITED", "Too many attempts. Please try again later.");
    }
  }

  private static String correlation(HttpServletRequest request) {
    return (String) request.getAttribute("correlationId");
  }
}
