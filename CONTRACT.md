# Mock Express webhook contract

**Submission type:** Individual

Receiver: `POST /webhooks/carrier/mock-express`

Authentication: exact `x-carrier-secret` match with the configured
`MOCK_EXPRESS_SECRET`.

Required JSON fields: non-empty `event_id`, non-empty `tracking`, one of
`COLLECTED`, `AT_HUB`, `ON_VAN`, `DROPPED_OFF` as `status`, and a parseable
`occurred_at` timestamp.

| Mock Express status | ShipHub state |
|---|---|
| `COLLECTED` | `picked_up` |
| `AT_HUB` | `in_transit` |
| `ON_VAN` | `out_for_delivery` |
| `DROPPED_OFF` | `delivered` |

| Scenario | HTTP response | Shipment state | History / notifications | Carrier retry? |
|---|---|---|---|---|
| Valid, newer event | `200 {"success":true,"status":"picked_up"}` (status is mapped for the event) | Shipment and corresponding order advance once through the existing state machine | One history row and one durable notification row, each keyed by carrier and event ID | No |
| Repeated event whose first delivery completed | `200 {"success":true,"duplicate":true}` | No change | No additional rows | No |
| Same event arrives while its claim is still being processed | `503 {"success":false,"error":"Event is currently being processed; retry later"}` | The first delivery remains the only writer | At most one history and one notification row | Yes; retry with backoff |
| Older event with a new ID | `200 {"success":true,"ignored":"stale_event"}` | No change; the timestamp ordering guard prevents regression | No history or notification row | No |
| Unknown status or malformed event | `400 {"success":false,"error":"Invalid Mock Express event"}` | No change | No rows | No; correct the event first |
| Unknown tracking number | `404 {"success":false,"error":"Unknown tracking number"}` | No change | No rows | No; correct tracking before resubmitting |
| Wrong or missing secret | `401 {"success":false,"error":"Invalid carrier secret"}` | No change | No rows | No automatic retry; correct the shared secret, then redeliver |
| Missing event ID | `400 {"success":false,"error":"Invalid Mock Express event"}` | No change | No rows | No; the carrier must provide an event ID |
| Database/storage unavailable | `503 {"success":false,"error":"Database temporarily unavailable"}` | No acknowledged partial state change; retry resumes safely if a write was already applied | Unique event keys prevent duplicate history or notification records on recovery | Yes |
| Same event ID reused with a different payload | `409 {"success":false,"error":"Event ID was already used for a different payload"}` | No change | No additional rows | No; assign a new event ID to a genuinely new event |

The receiver inserts a `(carrier, event_id)` claim before processing. A completed
claim is retained as the durable idempotency record, so a replay gets `200`
instead of causing the carrier to retry indefinitely. An in-progress claim gets
`503` so a concurrent duplicate is not falsely acknowledged while the original
could still fail. Failed processing releases its claim; the shipment's last
carrier event marker and unique history/notification indexes make a retry safe
even if failure happened after the shipment update. A persisted notification
row is the notification handoff record; downstream delivery can consume that
record without repeating shipment transitions.

The event timestamp is compared against the shipment's last accepted carrier
timestamp. Older timestamps (including equal timestamps under a different
event ID) are acknowledged and ignored. Events that violate the state machine
return `409` and are not retried automatically. The receiver intentionally
does not interpret event arrival order as shipment order.
