package vn.nexapay.identity;

import java.time.Clock;
import java.util.Map;
import org.springframework.context.annotation.*;
import org.springframework.core.annotation.Order;
import org.springframework.http.HttpMethod;
import org.springframework.security.authentication.*;
import org.springframework.security.authentication.dao.DaoAuthenticationProvider;
import org.springframework.security.config.annotation.web.builders.HttpSecurity;
import org.springframework.security.config.http.SessionCreationPolicy;
import org.springframework.security.core.userdetails.UserDetailsService;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.springframework.security.crypto.password.*;
import org.springframework.security.web.SecurityFilterChain;
import org.springframework.security.web.context.*;
import org.springframework.security.web.csrf.*;
import org.springframework.security.web.savedrequest.NullRequestCache;
import org.springframework.security.web.servlet.util.matcher.PathPatternRequestMatcher;
import vn.nexapay.shared.ApiErrors;
import vn.nexapay.shared.ApiPayloadLimitFilter;

@Configuration
public class SecurityConfiguration {
  @Bean
  PasswordEncoder passwordEncoder() {
    return new DelegatingPasswordEncoder("bcrypt", Map.of("bcrypt", new BCryptPasswordEncoder(12)));
  }

  @Bean
  AuthenticationManager authenticationManager(UserDetailsService users, PasswordEncoder encoder) {
    DaoAuthenticationProvider provider = new DaoAuthenticationProvider(users);
    provider.setPasswordEncoder(encoder);
    return new ProviderManager(provider);
  }

  @Bean
  HttpSessionSecurityContextRepository securityContextRepository() {
    return new HttpSessionSecurityContextRepository();
  }

  @Bean
  HttpSessionCsrfTokenRepository csrfTokenRepository() {
    return new HttpSessionCsrfTokenRepository();
  }

  @Bean
  @Order(1)
  SecurityFilterChain mobileSecurity(
      HttpSecurity http, MobileSessionService sessions, ApiErrors errors) throws Exception {
    var paths = PathPatternRequestMatcher.withDefaults();
    var mobile = paths.matcher("/api/v1/mobile/auth/**");
    var api = paths.matcher("/api/**");
    var sandbox = paths.matcher("/api/v1/sandbox/**");
    http.securityMatcher(
            request ->
                mobile.matches(request)
                    || (api.matches(request)
                        && !sandbox.matches(request)
                        && MobileBearerAuthenticationFilter.selectsBearer(request)))
        .sessionManagement(s -> s.sessionCreationPolicy(SessionCreationPolicy.STATELESS))
        .securityContext(c -> c.securityContextRepository(new NullSecurityContextRepository()))
        .requestCache(c -> c.requestCache(new NullRequestCache()))
        .csrf(c -> c.disable())
        .logout(l -> l.disable())
        .addFilterAfter(
            new MobileBearerAuthenticationFilter(sessions, errors),
            SecurityContextHolderFilter.class)
        .addFilterBefore(
            new ApiPayloadLimitFilter(errors),
            org.springframework.security.web.access.intercept.AuthorizationFilter.class)
        .authorizeHttpRequests(
            a ->
                a.requestMatchers(
                        HttpMethod.POST,
                        "/api/v1/mobile/auth/register",
                        "/api/v1/mobile/auth/login",
                        "/api/v1/mobile/auth/refresh")
                    .permitAll()
                    .requestMatchers(
                        HttpMethod.GET,
                        "/api/v1/mobile/auth/session",
                        "/api/v1/wallets/me",
                        "/api/v1/me",
                        "/api/v1/demo-fundings/capabilities",
                        "/api/v1/transfers/capabilities",
                        "/api/v1/recipients/*",
                        "/api/v1/transfers/*",
                        "/api/v1/transactions",
                        "/api/v1/transactions/*/*",
                        "/api/v1/commands",
                        "/api/v1/commands/*/*",
                        "/api/v1/payment-requests/capabilities",
                        "/api/v1/merchants/me",
                        "/api/v1/merchants/*/wallet",
                        "/api/v1/merchants/*/payment-requests",
                        "/api/v1/merchants/*/payment-requests/*",
                        "/api/v1/merchants/*/payment-requests/by-key/*",
                        "/api/v1/merchants/*/payments/summary",
                        "/api/v1/merchants/*/refunds",
                        "/api/v1/merchants/*/refunds/*",
                        "/api/v1/checkout/*",
                        "/api/v1/mock-bank/capabilities",
                        "/api/v1/mock-bank/operations",
                        "/api/v1/mock-bank/operations/*",
                        "/api/v1/mock-bank/operations/by-command/*/*",
                        "/api/v1/notifications",
                        "/api/v1/notifications/unread-count")
                    .authenticated()
                    .requestMatchers(
                        HttpMethod.POST,
                        "/api/v1/mobile/auth/logout",
                        "/api/v1/demo-fundings",
                        "/api/v1/transfers",
                        "/api/v1/checkout/*/pay",
                        "/api/v1/merchants/*/payment-requests",
                        "/api/v1/merchants/*/payment-requests/*/cancel",
                        "/api/v1/merchants/*/payments/*/refunds",
                        "/api/v1/mock-bank/deposits",
                        "/api/v1/mock-bank/withdrawals",
                        "/api/v1/notifications/*/read")
                    .authenticated()
                    .requestMatchers(HttpMethod.PATCH, "/api/v1/me")
                    .authenticated()
                    .anyRequest()
                    .denyAll())
        .exceptionHandling(
            e ->
                e.authenticationEntryPoint(
                        (r, s, x) ->
                            errors.write(
                                r, s, 401, "UNAUTHENTICATED", "Please log in to continue."))
                    .accessDeniedHandler(
                        (r, s, x) ->
                            errors.write(r, s, 403, "ACCESS_DENIED", "Request not allowed.")));
    return http.build();
  }

  @Bean
  SecurityFilterChain security(
      HttpSecurity http,
      ApiErrors errors,
      Clock clock,
      AdminAccess adminAccess,
      HttpSessionSecurityContextRepository context,
      HttpSessionCsrfTokenRepository csrf)
      throws Exception {
    http.securityContext(c -> c.securityContextRepository(context))
        .requestCache(c -> c.requestCache(new NullRequestCache()))
        .csrf(
            c ->
                c.csrfTokenRepository(csrf)
                    .ignoringRequestMatchers(
                        request ->
                            request.getMethod().equals("POST")
                                && (request.getRequestURI().equals("/api/v1/demo-webhooks/events")
                                    || request.getRequestURI().equals("/api/v1/sandbox/checkouts")
                                    || request
                                        .getRequestURI()
                                        .equals("/api/v1/mock-bank/callbacks"))))
        .authorizeHttpRequests(
            a ->
                a.requestMatchers(
                        "/api/v1/auth/csrf",
                        "/api/v1/auth/login",
                        "/api/v1/auth/register",
                        "/error")
                    .permitAll()
                    .requestMatchers(
                        org.springframework.http.HttpMethod.GET,
                        "/api/v1/checkout/*",
                        "/api/v1/sandbox/checkouts/*",
                        "/api/v1/sandbox/payments/*")
                    .permitAll()
                    .requestMatchers(
                        org.springframework.http.HttpMethod.POST,
                        "/api/v1/demo-webhooks/events",
                        "/api/v1/sandbox/checkouts",
                        "/api/v1/mock-bank/callbacks")
                    .permitAll()
                    .requestMatchers("/api/v1/console/**")
                    .access(
                        (auth, requestContext) -> {
                          if (!(auth.get().getPrincipal()
                              instanceof vn.nexapay.shared.ActorPrincipal actor))
                            return new org.springframework.security.authorization
                                .AuthorizationDecision(false);
                          try {
                            adminAccess.requireCurrentAdmin(actor.id());
                            return new org.springframework.security.authorization
                                .AuthorizationDecision(true);
                          } catch (vn.nexapay.shared.ApiFailure ex) {
                            return new org.springframework.security.authorization
                                .AuthorizationDecision(false);
                          }
                        })
                    .requestMatchers("/api/**")
                    .authenticated()
                    .anyRequest()
                    .permitAll())
        .exceptionHandling(
            e ->
                e.authenticationEntryPoint(
                        (r, s, x) ->
                            errors.write(
                                r, s, 401, "UNAUTHENTICATED", "Vui lòng đăng nhập để tiếp tục."))
                    .accessDeniedHandler(
                        (r, s, x) ->
                            errors.write(
                                r,
                                s,
                                403,
                                x instanceof CsrfException ? "CSRF_INVALID" : "ACCESS_DENIED",
                                "Yêu cầu không được phép. Hãy làm mới phiên rồi thử lại.")))
        .logout(
            l ->
                l.logoutUrl("/api/v1/auth/logout")
                    .invalidateHttpSession(true)
                    .clearAuthentication(true)
                    .deleteCookies("JSESSIONID")
                    .logoutSuccessHandler((r, s, a) -> s.setStatus(204)))
        .headers(
            h ->
                h.contentSecurityPolicy(
                    c ->
                        c.policyDirectives(
                            "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; font-src 'self'; object-src 'none'; base-uri 'self'; frame-ancestors 'none'")))
        .addFilterAfter(new SessionExpiryFilter(clock), SecurityContextHolderFilter.class)
        .addFilterAfter(new ApiPayloadLimitFilter(errors), CsrfFilter.class);
    return http.build();
  }
}
