# Refactoring notes: nRF54L15 evaluate API to RTK Query

Apart from a few intended changes (see “Intended changes”), the refactoring
keeps the behaviour as it is. This file lists the problems which existed before
and are **not** fixed by it, so that they can be fixed separately.

Paths are relative to `src/features/flows/nRF54L15/evaluate/`. The API itself
(`baseQuery.ts`, `memfaultApi.ts`, `memfaultSlice.ts`) is shared by all flows
and is in `src/features/memfault/`.

## TODO: manual test

The automated tests fake the server, the sign-in and the device. So before
releasing this, test it with a real nRF54L15 DK, the nRF Toolbox mobile app and
a myNordic account:

- [ ] Sign in. Organizations and projects are loaded.
- [ ] Switch the organization. The projects of the new one are loaded.
- [ ] Trigger a crash. It is shown, and a crash from before is not shown as new.
- [ ] Register the device. It appears in nRF Cloud.
- [ ] Go offline. An error is shown, and after going online again Retry works.
- [ ] Sign out and sign in as another user. Only the data of that user is shown.

### Suggestion: let an AI assistant do it through the dev port

Start nRF Connect for Desktop with an open Chrome DevTools port. Then an AI
assistant like Claude can connect to it, operate the app, and check the screens,
the requests and the console. Quit the launcher before, then run (macOS):

```bash
npm run build:dev
"/Applications/nRF Connect for Desktop.app/Contents/MacOS/nRF Connect for Desktop" --open-local-app pc-nrfconnect-quickstart --remote-debugging-port=9223
```

`http://localhost:9223/json` should then list the windows. 9223 is the port
which the launcher uses in its own `app:debug` script. (Not tried yet)

- The assistant can also simulate what is hard to cause by hand, like being
  offline, an expired token (401) or an error of the server (500).
- A person still has to sign in, press the buttons on the DK and use the mobile
  app.
- Registering changes the selected project in nRF Cloud, so use a test project.
- While the port is open, every program on the computer can control the app and
  use the signed-in session. Use a test account if possible, and quit the app
  afterwards.

## Intended changes

- Errors are those of RTK Query, and `toError` describes them where they leave
  it. So every text now starts with what failed, also for network errors, e.g.
  `Failed to fetch projects: TypeError: Failed to fetch`, and with `Error:`
  instead of `HttpError:`.
- A 401 for a Memfault token which was only just fetched is shown as an error.
  Before, one more token was fetched and the request was sent again.
- Organizations and projects are queries, which `Authenticate.tsx` uses through
  hooks. They are cached, and loaded again if the screen was closed for more
  than a minute. While the projects are loading, the organization can already be
  changed. Retry repeats only the request which failed.
- Errors on the Authenticate screen are shown without the context which is only
  meant for the report. The report always says `Authenticate / connect`, also
  after switching the organization.
- Signing in clears the old session before the sign-in instead of after it.
- The registration does not need a stored access token, because the base query
  fetches a missing one.

## Unavoidable differences

Users do not notice these, they only concern the log and the error reports:

- The stack trace of a failed request ends in `asThunk`, not in the function
  which sent the request. RTK Query returns errors as plain objects, so a new
  `Error` has to be created.
- If a reply lacks an expected field or is a text instead of an object, RTK
  Query logs an additional message about an unhandled error.

## TODO: use more of RTK Query

Only the requests themselves use RTK Query. These parts were left out, because
they change the behaviour. They also solve most of the problems listed below.

- [ ] `TestCrash.tsx`: turn `getCrashReport` into a query and use
      `pollingInterval` instead of the polling loop in `crashReportEffects.ts`.
      Set `keepUnusedDataFor: 0`, ignore results while `isFetching`, and skip
      the query after an error, because RTK Query continues polling after
      errors.
- [ ] Combine the three requests for uploading symbols into one endpoint.

## TODO: session

- [ ] Signing out while a token is being fetched: the late reply stores the
      token of the previous user, and the next user would use it. Possible fix:
      abort the running requests when the session is cleared. (No test yet)
- [ ] A token reply without `access_token` leads to requests with
      `Bearer undefined`. It should be an error. (`it.failing`)

## TODO: organizations and projects

- [ ] Skip after a failed switch continues with the new organization but the
      project of the previous one.
- [ ] Only the first page of organizations and projects is loaded. According to
      the Memfault documentation most lists have pages with 20 entries by
      default, but it does not say so for these two endpoints.

## TODO: registration

- [ ] The first project key is used, even if it has a `deactivated_date`.

## TODO: error texts

- [ ] `reportEvaluateError` changes the message of the error, so users see
      internal context like
      `Error: [Device registration / register] Device registration failed (500)`.
- [ ] Replies without the expected fields lead to texts like
      `TypeError: Cannot read properties of undefined`. They should be a proper
      error. RTK Query also logs them as unhandled errors.

## Tests

Tests marked with `it.failing` describe the correct behaviour. They succeed as
long as the problem exists. After fixing a problem, change `it.failing` to `it`.
