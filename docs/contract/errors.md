# Error vocabulary

Every error response is `{"code": "...", "message": "...", "retryable": true|false}`. The `code` is one of the values below and is the stable contract. The `message` is human-readable and may change. A few codes add `details`, an object with what the caller needs to act on the error. Each code that has one says so below. Applying a seating plan (C84) adds `details.party` to any refusal that is about one party of the plan: `{"id": "..."}` for a reservation the plan lists, `{"clientId": "..."}` for a party it adds.

`retryable` is `true` when repeating the same request, unchanged, may succeed later: after the `Retry-After` of a `429`, or with the same idempotency key for a write. It is `false` when the caller must change something first, such as the input, the credentials, or its view of the venue (a `slot_taken` means query availability again, not retry). Each code below says which it is.

## Request errors

- `invalid_request`: the request is malformed or fails validation. A body over 16 KB under `/v1/public/` or over 256 KB on regular routes gets it (assistant chat has its own attachment limit), and so does a staff write made with a session cookie whose body is not `application/json`. Not retryable.
- `venue_not_found`: the venue does not exist, or the caller cannot see it. Indistinguishable from not found. Not retryable.
- `reservation_not_found`: the reservation does not exist, or the caller cannot see it. Not retryable.
- `waitlist_entry_not_found`: the waitlist entry does not exist, or the caller cannot see it. Not retryable.
- `guest_not_found`: the guest does not exist, belongs to another venue, was merged into another guest, or was cleared by retention. Indistinguishable from not found. Not retryable.

## Public profile

- `public_profile_incomplete`: the public profile cannot be turned on without a venue name, `street`, `locality` and `country`, or a `latitude` was given without a `longitude` (or the reverse). `409`. Nothing changed. Not retryable.

## Online booking and the self-service link

The guest-facing routes under `/v1/public/` and the `online-booking` settings. See [ADR-0017](../adr/0017-booking-widget-and-self-service-link.md). An unknown, rotated or disabled booking key answers `venue_not_found`, as an unknown venue does.

- `online_booking_incomplete`: online booking cannot be turned on without a venue name and at least one service bookable online, meaning a service named in `services` (any service when it is null) that opens on at least one of the online `weekdays`. `409`. Nothing changed. Not retryable.
- `online_booking_limit`: the contact already holds the venue's `maxOpenBookingsPerContact` future `booked` bookings made online. Public create only. `409`. Nothing is booked. Not retryable.
- `self_service_link_invalid`: the self-service token does not work. It is missing or malformed, its id is unknown, its secret is wrong, or the link expired, was revoked, or belongs to an erased booking. One answer for every cause, which names no venue and no booking. `404`. Not retryable.
- `self_service_closed`: the booking can no longer be changed or cancelled through the link, because it is not `booked` or it starts within the venue's `selfServiceCutoffMinutes`. Reading through the link still works. `409`. Not retryable.
- `reservation_changed`: the `version` sent with a self-service modify is not the stored version, because the booking changed after the guest read it. Read it again, then send the change with the new version. `409`. Nothing changed. Not retryable. A seating plan answers it for a listed reservation in the same way (C84).
- `waitlist_unavailable`: the public waitlist join cannot take this entry. The venue's waitlist or email is off, the date is closed or outside the booking window, or a cap is reached (per contact, per contact and date, or per date in the venue). One answer for every cause, which does not say which. Public waitlist join only ([ADR-0021](../adr/0021-widget-day-status-zones-waitlist.md), C68 to C71). `409`. Nothing is written and no email is sent. Not retryable.

## Assistant

The in-app assistant of the staff app. See [ADR-0027](../adr/0027-in-app-assistant.md).

- `assistant_unavailable`: the instance has no AI Gateway credential. Assistant model catalog, chat and list reading only. `503`. Not retryable. Configure a gateway credential first.
- `assistant_model_unavailable`: the selected model is absent from the eligible catalog or the catalog has no eligible models. Assistant chat and list reading only. `409`. Choose a model from the refreshed catalog. Not retryable.
- `assistant_attachment_invalid`: an assistant attachment is not an inline image or an inline document of a type the selected model reads (PDF, Word, Excel, PowerPoint, OpenDocument text, RTF, JSON, `text/*`), or exceeds the attachment or request size limit. Assistant chat and list reading only. `400`. Change the attachment before retrying. Not retryable.
- `assistant_list_unreadable`: the model read no list of parties in the files sent, or its provider would not take them. Reading a list only ([ADR-0031](../adr/0031-seating-plan.md), C86). `400`. Send a clearer file, or enter the parties by hand. Not retryable.
- `assistant_retention_unavailable`: files go only to model providers that keep nothing of them, and the gateway has none for this model, or the instance's gateway account may not ask for one. Assistant chat (as the stream's error text) and list reading. `503`. Not retryable. Change the model, or the instance's gateway account.

## Auth

- `unauthorized`: the caller is not authenticated. Not retryable.
- `forbidden`: the caller is authenticated but lacks the role for the operation, or made a write with a session cookie from an `Origin` the instance does not trust (`BETTER_AUTH_URL`, `TRUSTED_ORIGINS`). Not retryable.
- `venue_creation_closed`: the instance does not let this account create a venue. Under `SIGNUP=first-user` and `SIGNUP=closed` only the owner may, so any other account, an invited one included, gets it with `403`. It is not `forbidden`, which is about a role in an existing venue. Nothing is created. Not retryable.
- `venue_not_enabled`: the venue's `enabled` is off, so a request made with an API key cannot add a reservation. Create, walk-in and the seat of a waitlist entry only, and only for a key: a staff session and the venue's own booking page are never refused by it. `403`. Nothing is written, whatever else is wrong with the request. An admin turns `enabled` on in the venue configuration, which needs a notice address (C6). Changing the request does not help (C82, [ADR-0030](../adr/0030-table-removal-and-outside-booking.md)). Not retryable.

## Rate limiting

- `rate_limited`: the caller sent too many requests of a limited kind. The response is `429` with a `Retry-After` header in whole seconds, the wait before retrying. The body is the same whatever the request named. The limited calls are sign-in and other writes under `/api/auth`, sign-up, invitation redemption, venue creation, and every request under `/v1/public/` (rules `public_read`, `public_booking`, `public_venue` and `self_service`). See [ADR-0007](../adr/0007-rate-limiting.md) and [ADR-0017](../adr/0017-booking-widget-and-self-service-link.md). Retryable.

## Availability and allocation

- `slot_taken`: the requested time is no longer available and no other eligible table remains. A public create gets it whenever no free table combination fits the party at that time, because the public channel never uses the overbooking ceiling. Not retryable.
- `party_size_too_large`: the party exceeds the venue's capacity, or the maximum of the service that covers the time. Not retryable.
- `party_size_too_small`: the party is below the minimum of the service that covers the time. Not retryable.
- `no_suitable_table`: no table combination fits the party, and the venue's overbooking ceiling leaves no room for it. A modify that would leave a booking without tables beyond that ceiling fails with it too. Not retryable.
- `table_required`: the reservation holds no table, so it cannot be seated. Staff assign a table with a modify first. A modify that would leave a seated reservation without tables fails with it too. A table that no longer exists counts as no table: a reservation that names one cannot be seated, put back to `booked` or `seated`, moved in time or grown until a modify gives it tables the venue has (C81). Not retryable.
- `table_in_use`: the table cannot be removed, because a reservation still holds it: one that is `booked` or `seated` and whose table time ends today or later by the venue's clock. `409`. Nothing changed. `details` is `{"reservations": n, "nextDate": "YYYY-MM-DD"}`, the number of those reservations and the venue-local date of the first. Move them to another table or cancel them, then remove the table. Table removal only (C81, [ADR-0030](../adr/0030-table-removal-and-outside-booking.md)). Not retryable.
- `table_unavailable`: the floor layout on during the visit does not offer a named table, or offers it only joined with others. `409`. Nothing changed. `details.tables` lists each with `id`, `name`, `reason` (`closed` or `joined`), `with` (the names of the others in the join) and `until` (when that layout ends, or null). Name other tables or another time. Staff writes only (C89, [ADR-0032](../adr/0032-floor-layouts.md)). Not retryable.
- `layouts_changed`: the floor layouts changed since the version the request carries. `409`. Nothing changed. `details.by` is who changed them. Read them again, then decide. Layout writes only (C87, [ADR-0032](../adr/0032-floor-layouts.md)). Not retryable.
- `outside_hours`: the time is outside the venue's hours or on a weekday the service does not open, off the slot grid, or after the last seating. Not retryable.
- `lead_time_violation`: the booking is too close to the requested time. On the public channel it also covers a start earlier than now, whatever the lead time, so a past date or an earlier time today fails with it (C62). Staff create is unaffected, and a walk-in is never held to it. Not retryable.
- `beyond_booking_horizon`: the date is further ahead than the venue's `maxAdvanceDays`. Not retryable.
- `date_blocked`: the venue takes no bookings on that date. Not retryable.
- `guest_booking_limit`: the guest already holds the venue's `maxActivePerGuestPerDay` active bookings on that date. Create only, because availability does not know the guest. Not retryable.
- `booking_declined`: the venue does not accept bookings for this contact. Show the guest a neutral message and send them to the venue directly. `409`. The body has no details: no reason, no date, no actor, and nothing about other entries. Create and the public waitlist join only (C72), because availability does not know the guest. A walk-in, a staff waitlist add and a seat from the waitlist are never declined. Not retryable.

`GET /availability/explain` returns `outside_hours`, `lead_time_violation`, `beyond_booking_horizon`, `date_blocked`, `party_size_too_small`, `party_size_too_large`, and `no_suitable_table` as reason codes in a `200` answer, with the same meaning.

## Guest

- `email_required`: the operation needs a guest contact and none was given. Not retryable.
- `confirmation_required`: the guest must confirm before the write is applied. Not retryable.
- `approval_required`: a human must approve before the write is applied. Not retryable.

## State

- `already_cancelled`: the reservation is already cancelled. Not retryable.
- `invalid_transition`: the requested status change is not allowed from the current status. A delete of a reservation that is not `cancelled` or `no_show` gets it too (C91): `409`, nothing changed. Not retryable.
- `too_early`: the status change is not due yet. A booking is seated from its own date on (venue time zone), and marked a no-show once its start time has passed. `409`. Nothing changed; the same request works once the time has come. Not retryable.
- `guest_merged`: a guest in a merge or unmerge is already merged into another guest. Not retryable.
- `guest_not_merged`: the guest to unmerge is not merged. Not retryable.
- `unmerge_unavailable`: the merge cannot be undone because its audit entry is missing or was cleared by erasure or retention. Not retryable.

## Invitations

- `invalid_invitation`: the token does not redeem. The id is unknown, the secret is wrong, or the invitation is expired, used, revoked, or bound to another email. One answer for every cause. Not retryable.
- `invitation_not_found`: the invitation does not exist, or belongs to another venue. Indistinguishable from not found. Not retryable.
- `invitation_redeemed`: the invitation is already redeemed, so it cannot be revoked. Not retryable.

A sign-up with a bad `X-Invitation-Token` fails on the auth route with `403` and the code `INVALID_INVITATION`. Auth routes are outside this contract.

## Members

- `member_not_found`: the user is not a member of this venue. An unknown id and a member of another venue only give the same answer. On `POST /v1/account/transfer-creator` it means the target is not a member of any venue the caller administers. Not retryable.
- `last_admin`: the removal or role change would leave the venue with no `admin`, so nothing changed. An admin removing themselves is the same case when no other admin remains. Not retryable.

## Idempotency and outcome

- `idempotency_in_flight`: a write with this key is already running. Retryable.
- `unknown_outcome`: the engine cannot tell whether the write landed. The client must retry with the same key or read back. Retryable.
- `transient`: a downstream dependency failed temporarily. Retryable.

## Notices and erasure

- `notice_address_required`: the venue has no notice address, so the engine cannot be turned on or the address cannot be cleared while on. Not retryable.
- `stale_second_factor`: the second factor used for erasure is no longer valid. Not retryable.

## Feed

- `expired_cursor`: the event cursor is older than the venue's retention period. Not retryable.

## Webhooks

- `webhook_not_found`: the webhook does not exist, or belongs to another venue. Indistinguishable from not found. Not retryable.
- `webhook_url_rejected`: the URL is not https, carries credentials, cannot be resolved, or resolves to a blocked address. The message does not say which. Not retryable.
- `webhook_limit_reached`: the venue already has the maximum of 5 webhook endpoints. Not retryable.

## Guest blocklist

- `blocklist_entry_not_found`: the blocklist entry does not exist, or belongs to another venue. Indistinguishable from not found. `404`. Not retryable.
- `blocklist_limit_reached`: the add would take the venue past 10,000 blocklist entries, so nothing was added. `409`. Not retryable.
