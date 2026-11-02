package vn.nexapay.notification;

import java.util.UUID;

public record NotificationTarget(UUID userId, String workspace, UUID merchantId) {
  public static NotificationTarget personal(UUID user) {
    return new NotificationTarget(user, "PERSONAL", null);
  }

  public static NotificationTarget business(UUID user, UUID merchant) {
    return new NotificationTarget(user, "BUSINESS", merchant);
  }

  public UUID scopeId() {
    return workspace.equals("PERSONAL") ? userId : merchantId;
  }
}
