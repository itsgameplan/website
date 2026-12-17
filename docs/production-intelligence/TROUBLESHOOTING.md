# Nothing arrives, or the figures look wrong

Always pass `onError` to the SDK and look at the codes. They never contain the key or any content.

## The SDK says

| Code | Cause | Do |
| --- | --- | --- |
| `missing_config` | A variable isn't set where the code runs | Set both, then deploy again |
| `invalid_endpoint` | Not `https`, or with a query | `https://<host>/api/telemetry/v1` |
| `browser` | The SDK runs in a browser | Move it to the server, and replace the key: it may have been exposed |
| `not_delivered`, reason `http_401` | Key wrong, revoked or expired | Create a new key |
| `not_delivered`, reason `http_403` | Monitoring paused or ended, or the project is archived | Turn it on under Deployments, or restore the project |
| `queue_full` | Gameplan unreachable for long | Check the network; use an outbox if every event counts |
| `adapter_failed` | The answer has an unexpected shape | The call is reported without tokens: check which function reads it |
| another code with a field | That field is invalid | Compare with [EVENT_SCHEMA](EVENT_SCHEMA.md) |

## Gameplan says

| Shown | Meaning |
| --- | --- |
| Waiting for first event | No event has ever been accepted from this application |
| A refusal beside the application | The last request was refused, with the reason |
| Gone quiet | Nothing for two days. Stopped, or nobody uses it |
| Events, but no figures | Wait a minute. Then check the filter: staging is hidden unless selected |
| Figures stay empty for everyone | The background worker isn't running: `npm run intelligence:worker`, or the cron call |
| "At least 12 USD" | Some calls have no price or no token counts |
| "unlisted" | The name isn't in the project's list |
| No success rate | The application reports no endings |

## Test the connection by hand

```
curl -i -X POST "$GAMEPLAN_TELEMETRY_URL/events" -H "Authorization: Bearer $GAMEPLAN_TELEMETRY_KEY" -H "Content-Type: application/json" \
  -d '{"schemaVersion":1,"eventId":"manual-check-0001","type":"feature.used","occurredAt":"<now, such as 2026-12-17T10:00:00Z>","feature":"support_chat"}'
```

202 means stored, 200 already known, 401 wrong key, 403 monitoring off, 422 invalid, with the field.
