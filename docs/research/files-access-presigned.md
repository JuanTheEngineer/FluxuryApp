# Files access through presigned links

Status: phase 1 built and tested locally (2026-12-15), not deployed. Phase 2 not started. Closes the BACKLOG item "Each tester can read and write every file in the files bucket".

## Problem

The browser used the Cognito Identity Pool role, which allowed `s3:GetObject`, `s3:PutObject` and `s3:ListBucket` on the whole files bucket. Keys are `sessions/<sessionId>/...`, so any signed-in tester who learns a session id can read or overwrite that session's lyrics and cover. `ListBucket` even lets them list every key.

## Design

The browser has no S3 permissions. To read or write a file it asks the sessions Lambda for a short link:

`POST /sessions/{id}/file-url` (Cognito authorizer)

```json
{ "file": "script" | "artwork", "method": "GET" | "PUT",
  "size": 1234,              // PUT only: exact byte length
  "ifMatch": "\"etag\"",     // PUT only, optional
  "ifNoneMatch": "*" }       // PUT only, optional
```

Response: `{ "url": "https://...", "method": "PUT", "headers": { ... }, "expiresIn": 900 }`. The browser sends the request to `url` with exactly `headers` and no `Authorization` header.

Rules the server enforces:

| Rule | How |
|---|---|
| Only the owner gets a link | DynamoDB `GetItem` on the session, `userId` must equal the token's `sub`. Missing session 404, other owner 403, no token 401. |
| The client never chooses a key | `file` is an allowlist (`script` -> `script.json`, `artwork` -> `artwork.jpg`). The key is built from the validated session id. |
| Session id is a uuid-shaped string | Same `isValidSessionId` check as delete. |
| Links expire | 15 minutes. |
| Upload size is capped | `size` is required and signed as `Content-Length` (cap 2 MB per file). S3 rejects any other length. |
| Conditional saves still work | `If-Match` / `If-None-Match` are signed, so S3 enforces them. The app's conflict protection is unchanged. |
| Stored type is fixed | `Content-Type` is signed (`application/json`, `image/jpeg`). A GET forces the same type with `response-content-type`. |
| The upload checksum trap | The SDK adds an empty-body checksum to presigned PUTs by default, which makes S3 reject real uploads. The client is created with `requestChecksumCalculation: 'WHEN_REQUIRED'`, and a test asserts no checksum parameter in the URL. |

Not part of this change: beats. `beats/<id>/audio.*` is already served by presigned links from the beats Lambda, and the browser never wrote beats directly (`uploadBeat` was dead code and is removed).

## Rollout (the order matters)

1. **Phase 1, additive.** `./deploy.sh infra` adds the endpoint and ships the new app. The old bucket permission is still on, so nothing can break and rollback is a revert + redeploy. Run the beta test.
2. **Phase 2, subtractive.** Remove the S3 actions from the Identity Pool role (`beta-stack.ts`), `./deploy.sh infra`, run the beta test again. Rollback: revert that one commit and redeploy.

## Definition of done

- [x] Server: owner gets a link; non-owner 403; missing session 404; no token 401; hostile ids, files, sizes and headers refused with 400 and no link issued (jest, real presigner).
- [x] Signed URL contents asserted: right bucket and key, 900 s, `content-length`, `content-type` and conditional headers signed, no checksum parameters.
- [x] CDK: the new route exists, uses the Cognito authorizer, and no method on it is open (jest).
- [x] App: no import of `@aws-sdk/client-s3` and no use of Cognito credentials anywhere under `src/` (architecture test). The package is removed from the app's dependencies.
- [x] App: upload and download send no `Authorization` header to S3, send exactly the server's headers, map 412/409 to the conflict error, and keep error status codes the store already understands (vitest).
- [x] App: a cover key outside `sessions/<id>/artwork.jpg` is refused without a network call.
- [x] Integration tests (save/reload, multi-copy, autosave) pass against a fake backend that enforces the same rules as the real one.
- [ ] Beta test (real S3): every S3 request is presigned (query signature, no `Authorization`), the conditional second save still returns 200, and asking for another user's session is refused with 403.
- [ ] Phase 2: CDK test asserts the Identity Pool role has no S3 permission; a beta test proves real Cognito credentials are denied by S3.
- [ ] Full suites green: vitest, jest, Playwright local, beta test after each phase.
