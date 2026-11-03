# NexaPay P1b — Operations runbook

Áp dụng cho portfolio VND mô phỏng, modular monolith/PostgreSQL, same-origin SPA/API. P1c bank callback/withdrawal hold và P2 dashboard chưa triển khai. Release evidence nằm ở [P1b-06](../../Implementation%20Plan/P1b-06-release-readiness.md); các trạng thái bên dưới là hướng dẫn vận hành, không tự chứng nhận public deployment.

## Khởi động và phân quyền DB

Từ root, cấu hình `.env` theo `.env.example`, Docker chạy, dùng:

```powershell
docker compose --env-file .env -f infra/compose.yaml config --quiet
docker compose --env-file .env -f infra/compose.yaml --profile app up --build -d app
```

Compose chạy job `migrate` cùng image trước app. Job chỉ nhận owner credential và thoát sau Flyway; app chỉ nhận app credential, `SPRING_FLYWAY_ENABLED=false`. Job được chọn bằng `NEXAPAY_MIGRATE_ONLY=true`, không mở HTTP/session/datasource ứng dụng. Volume hiện hữu giữ nguyên, V1–V10 đã áp dụng thì không sửa checksum; V10 chỉ bổ sung query_scope nullable, audit cũ giữ NULL. Khởi động backend trực tiếp để phát triển vẫn có thể dùng Flyway startup theo cấu hình hiện hữu; deployment local/CI dùng job riêng.

Để chạy kiểm thử migration V6, chuẩn bị binary fixture một lần trước backend verify:

```powershell
python infra/prepare-migration-fixture.py
./backend/mvnw.cmd -f backend/pom.xml -B -ntp -Pweb verify
```

Script chỉ archive backend commit1051349 vào `.tools/migration-fixture-1051349`, không đổi HEAD hoặc dữ liệu runtime. Chỉ build legacy fixture bỏ chạy lại legacy tests; current PostgreSQL suites vẫn chạy đầy đủ. Upgrade test tạo money qua legacy APIs trong disposable PostgreSQL, so sánh business/ledger/quota/results/audit rồi chạy migrations và current replay/no-backfill.

## Cấp hoặc thu hồi ADMIN

Tạo tài khoản giả bằng UI bình thường, lấy UUID từ session hiện tại. Operator có DB owner connection chạy script với đủ target/action/reason/operator:

```powershell
Get-Content infra/admin-access.sql -Raw | docker compose --env-file .env -f infra/compose.yaml exec -T db psql -U nexapay_owner -d nexapay -v 'target=REPLACE_WITH_USER_UUID' -v action=GRANT -v 'reason=Local portfolio operator' -v operator=local-operator
```

Thay action bằng REVOKE để thu hồi. Không default admin, signup role setter hoặc web API grant. SYSTEM audit ghi operator reference/reason/before/after trong cùng commit. Role trong cookie/principal không thay thế current DB role; session đang mở bị từ chối sau revoke. Console kiểm tra lại quyền khi mount/poll, xóa cache đặc quyền khi bị403; Wallet/Business vẫn kiểm ownership riêng dù actor là ADMIN.

## Khóa và mở khóa ví

Console → Người dùng và ví → tìm UUID user/wallet hoặc tên hiển thị → ví → Khóa/Mở khóa → nhập lý do → xác nhận. Status và audit commit cùng nhau, không sửa balance/ledger. Blank/control/over500 codepoints bị400; stale expectedStatus409 cần tải trạng thái mới; no-op không tạo transition audit mới.

Account lock tuần tự hóa với money. Lệnh đã được chấp nhận trước lock hoàn tất rồi lock mới có hiệu lực; lock trước intent chặn funding/P2P/payment hoặc refund từ ví nguồn bị khóa. Refund về payer gốc LOCKED vẫn được nhận theo Money Spec. Không dùng khóa ví làm lý do replay money intent với key mới.

## Điều tra kết quả

Console → Giao dịch: lọc FUNDING/TRANSFER/PAYMENT/REFUND, terminal SUCCEEDED/FAILED, UTC [from,to), account ID hoặc operation/command/payment/journal ID. FUNDING hiển thị stored DEMO_FUNDING theo canonical Console type. PAYMENT operation ID là attempt ID; capture ID riêng, failed attempt không có payment/journal. Detail chỉ hiển thị persisted facts/legs/events; audit link theo resource lấy lịch sử phân trang đầy đủ. Không có trạng thái PROCESSING lịch sử được suy đoán.

Audit lọc actor/action/resource/time, default20/max100. USER hoặc SYSTEM/operator reference, outcome/correlation, reason/before/after là immutable. Mỗi authorized investigation request thêm một access audit; audit search đọc kết quả trước rồi ghi đúng một access event, nên sự kiện đọc mới xuất hiện ở request sau. V10 bổ sung queryScope: IDs, loại/status, UTC bounds, limit/cursorProvided; user search chỉ NONE/ID/NAME và UUID, không lưu tên/cursor/kết quả. Audit cũ queryScope=NULL. Không edit/delete/export audit. Overview phân biệt nhóm user/wallet được tạo trong window với backlog delivery hiện tại toàn hệ thống; không cộng payment+refund thành volume tổng gây đếm lặp.

## Delivery và phục hồi

Business → Delivery webhook chỉ xem WEBHOOK của merchant OWNER hiện tại. Console → Delivery xem cả IN_APP/WEBHOOK và history từng cycle/attempt. WEBHOOK DELIVERED nghĩa là quan sát2xx và ACK có lease hợp lệ; IN_APP COMPLETED nghĩa là projection notification đã commit. READY/LEASED/RETRY/FAILED là trạng thái gửi, độc lập kết quả tiền.

Mỗi claim reserve attempt durable trước side effect; lease30s, HTTP deadline5s, không giữ DB transaction/row lock trong HTTP. Eight attempts/cycle, retry delays từ thời điểm thất bại:10s,30s,2m,10m,30m,2h,6h. Mất worker/ACK có thể sinh duplicate send, receiver durable inbox dedup bằng event ID+raw-byte hash. Event/payload không đổi, retry ký timestamp mới. Old version được receipt/dedup nhưng không làm lùi projection. Lease hết hạn ghi UNOBSERVED, không suy đoán side effect thất bại.

FAILED → ADMIN mở detail → Gửi lại delivery → reason → xác nhận. Một cycle mới cho cùng event/delivery; simultaneous requests trả existing pending recovery cycle, không mở thêm cycle. History cũ giữ nguyên; retry+reason audit atomic. DELIVERED/COMPLETED hoặc initial pending409. IN_APP failed projection cũng dùng cùng Console recovery capability. Mất phản hồi thì tải lại detail/cycle/attempt trước; không replay payment/refund vì delivery lỗi. Audit action DELIVERY_RETRIED dẫn lại reason/before FAILED/after READY.

## Receiver và cấu hình

Chỉ exact POST `/api/v1/demo-webhooks/events` miễn browser session/CSRF, thay bằng raw HMAC-SHA256. Mọi delivery/retry/money API vẫn session+CSRF. Event header ID phải khớp envelope; timestamp Unix seconds, tolerance300s; ký `timestamp + '.' + raw UTF8 body`, không parse/serialize lại trước verify. Body tối đa8192 bytes. Budget mặc định300 request/phút/process (UTC fixed window), kể cả signature failures; config NEXAPAY_WEBHOOK_RECEIVER_REQUESTS_PER_MINUTE1..100000, quá budget429 không parse/ghi DB. Cùng ID/cùng bytes2xx, khác bytes409 và durable conflict record. Receiver không gọi MoneyPostingService.

`NEXAPAY_WEBHOOK_ENABLED` mặc định false ngoài cấu hình local rõ ràng. Khi bật, yêu cầu secret environment ít nhất32 ký tự và exact target thuộc allowed-targets; chỉ destination key DEMO_MERCHANT, không URL client input. Local profile cho HTTP loopback đúng path; public bắt buộc HTTPS, không userinfo/query/fragment/private resolved target/redirect. Secret không ra frontend/API hoặc được ghi vào repository; `.env.example` chỉ có dummy local key. Khi đổi key, cập nhật sender/receiver đồng bộ, kiểm tra thời gian UTC. Production egress/DNS-rebinding policy và public-host smoke chỉ được xác nhận khi có host thực tế; môi trường local này chưa kiểm chứng public network.

## Quan sát và xử lý lỗi

Micrometer đăng ký `nexapay.outbox.backlog`, `nexapay.outbox.lag.seconds`, `nexapay.outbox.attempts`, `nexapay.outbox.retries`, `nexapay.outbox.failures`; counter labels chỉ channel, không event/user/secret. Console overview có backlog/FAILED counts từ DB. Actuator mặc định chỉ expose health/info; không tự mở metrics công khai.

SQL chỉ đọc để đối chiếu worker/delivery:

```sql
SELECT consumer,status,count(*) FROM outbox_dispatches GROUP BY consumer,status;
SELECT id,event_id,consumer,status,cycle,attempts,next_at,error_code
FROM outbox_dispatches WHERE status='FAILED' ORDER BY next_at,id LIMIT 100;
SELECT cycle,attempt,started_at,finished_at,outcome,error_code,http_status
FROM dispatch_attempts WHERE dispatch_id='REPLACE_WITH_DELIVERY_UUID'
ORDER BY cycle DESC,attempt DESC LIMIT 100;
```

READY không chạy: kiểm worker-enabled và process scheduler/DB connectivity. RETRY: xem nextAt, code HTTP_nXX/NETWORK_TIMEOUT/NETWORK_UNAVAILABLE;5xx/timeout không đổi money.401 receiver: kiểm key/config/clock/raw bytes. FAILED: điều tra attempts rồi audited recovery. Không xóa outbox, sửa payload, sửa balance hoặc reset volume để bỏ lỗi. Đối soát chỉ đọc:

```powershell
Get-Content infra/reconcile.sql -Raw | docker compose --env-file .env -f infra/compose.yaml exec -T db psql -U nexapay_app -d nexapay
```

## CSV

Wallet history/Business payments/refunds → áp dụng filters → Xuất CSV. UTF8 quoted fields/CRLF, UTC timestamps, integer VND strings. Personal columns: operation_id, operation_type, direction, status, amount, currency, fee, created_at, source_wallet_id, destination_wallet_id, sender_name, recipient_name, note, payment_id, journal_id, error_code. Payments: payment_id, request_id, amount, currency, paid_at, payer_name, refunded_amount, refundable_amount, refund_status, journal_id. Refunds: refund_id, payment_id, amount, currency, status, created_at, payer_name, note, journal_id, error_code.

Max10000 data rows,10001→422 EXPORT_LIMIT_EXCEEDED trước attachment headers; thu hẹp ngày/filter, không truncate. Empty200 chỉ header. Toàn file dùng một REPEATABLE READ snapshot; user text có formula prefix sau whitespace/control được neutralize trước quoting, trusted money không đổi. Server ownership/no-store/ASCII filenames; browser xác thực response/content type, không lưu JSON error thành CSV, hủy response cũ khi đổi actor/workspace/filter và revoke object URLs. Không PDF/admin export.

## Restart smoke và giới hạn bằng chứng

Chạy với duy nhất worker runtime do smoke sở hữu. Local đang mở Compose app thì tạm stop app trước, giữ DB/volume, rồi khởi động lại sau smoke:

```powershell
docker compose --env-file .env -f infra/compose.yaml stop app
try {
  node infra/runtime-smoke.mjs
  if ($LASTEXITCODE -ne 0) { throw "Runtime smoke failed" }
} finally {
  docker compose --env-file .env -f infra/compose.yaml --profile app up -d app
}
```

Smoke chạy owner-only migration rồi packaged JAR không owner credential; tạo dữ liệu giả qua API, reserve expired IN_APP/WEBHOOK attempts scoped vào event mới, gửi raw signed receipt trước ACK rồi restart. Kiểm lease recovery/receiver dedup/inbox/delivery/CSV/new deep links, stale session401/re-auth, old money replay và journal count không tăng. Không chạy đồng thời worker khác trong cùng DB. CI bắt đầu DB-only nên không có Compose worker cạnh tranh. Test fixtures không chứng minh tám process crash vật lý; eight real HTTP503/deadline/redirect được WebhookIntegrationTest kiểm riêng.

Full axe reports giữ nguyên. Chỉ direct-body `i[data-tabster-dummy]` aria-hidden-focus proxies được phân loại upstream Tabster #288/#601; application violations vẫn phải0 và keyboard/focus thực được test. Không tuyên bố WCAG certification hoặc toàn bộ vendor DOM zero findings. Public smoke NOT RUN khi chưa có host/budget; local green không đồng nghĩa GitHub Actions đã chạy/passed.
