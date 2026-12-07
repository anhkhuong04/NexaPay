package vn.nexapay.identity;

import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import java.io.IOException;
import java.util.Collections;
import java.util.List;
import org.springframework.http.HttpHeaders;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.web.filter.OncePerRequestFilter;
import vn.nexapay.shared.ApiErrors;

public class MobileBearerAuthenticationFilter extends OncePerRequestFilter {
  private static final String SCHEME = "Bearer";
  private final MobileSessionService sessions;
  private final ApiErrors errors;

  MobileBearerAuthenticationFilter(MobileSessionService sessions, ApiErrors errors) {
    this.sessions = sessions;
    this.errors = errors;
  }

  static boolean selectsBearer(HttpServletRequest request) {
    return Collections.list(request.getHeaders(HttpHeaders.AUTHORIZATION)).stream()
        .anyMatch(header -> header.stripLeading().split("\\s+", 2)[0].equalsIgnoreCase(SCHEME));
  }

  public static boolean authenticatedMobile(Authentication authentication) {
    return authentication != null
        && authentication.getDetails() instanceof MobileSessionService.Access;
  }

  @Override
  protected void doFilterInternal(
      HttpServletRequest request, HttpServletResponse response, FilterChain chain)
      throws ServletException, IOException {
    List<String> headers = Collections.list(request.getHeaders(HttpHeaders.AUTHORIZATION));
    if (headers.isEmpty()) {
      chain.doFilter(request, response);
      return;
    }
    String value = headers.getFirst();
    String prefix = SCHEME + " ";
    if (headers.size() != 1 || !value.regionMatches(true, 0, prefix, 0, prefix.length())) {
      reject(request, response);
      return;
    }
    var access = sessions.authenticate(value.substring(prefix.length())).orElse(null);
    if (access == null) {
      reject(request, response);
      return;
    }
    var principal = access.principal();
    var authentication =
        UsernamePasswordAuthenticationToken.authenticated(
            principal, null, principal.getAuthorities());
    authentication.setDetails(access);
    var context = SecurityContextHolder.createEmptyContext();
    context.setAuthentication(authentication);
    SecurityContextHolder.setContext(context);
    chain.doFilter(request, response);
  }

  private void reject(HttpServletRequest request, HttpServletResponse response) throws IOException {
    response.setHeader(HttpHeaders.WWW_AUTHENTICATE, SCHEME);
    errors.write(request, response, 401, "UNAUTHENTICATED", "Please log in to continue.");
  }
}
