# Keys

A key belongs to one application in one environment: `gplan_p_...` for production, `gplan_s_...` staging, `gplan_d_...` development.

- It is shown once. Gameplan stores only a SHA-256 digest and the first part as its name.
- It can only send events. It can't read anything.
- People who may edit the project can create and revoke keys. Every change is in the project's activity, without the key.

## Replacing a key

1. Deployments, **Replace key**. Choose how long the old one keeps working.
2. Put the new key in the application and restart it.
3. Check that "last used" of the new key moves. Then the old one may go.

## If a key leaks

Revoke it at once and create a new one. Whoever had it could only add false usage, not read data. A key is refused from the next request on.

Ending the monitoring of an application revokes all its keys. Pausing keeps them, but events are refused while it lasts.

## Never

Put a key in browser code, a `NEXT_PUBLIC_` variable, a repository, a ticket or a chat.
