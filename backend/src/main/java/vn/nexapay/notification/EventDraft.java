package vn.nexapay.notification;

import java.time.Instant;
import java.util.*;

public record EventDraft(
    String type,
    String aggregateType,
    UUID aggregateId,
    long aggregateVersion,
    Instant occurredAt,
    int schemaVersion,
    Map<String, Object> data,
    List<NotificationTarget> recipients,
    UUID merchantId) {}
