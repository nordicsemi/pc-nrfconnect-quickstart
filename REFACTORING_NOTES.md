# Refactoring notes: nRF54L15 evaluate API to RTK Query

The refactoring keeps the behaviour exactly as it is. This file lists the
problems which existed before and are **not** fixed by it, so that they can be
fixed separately.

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

## Intended change

- Replies are parsed according to their content type: JSON if it is JSON or
  missing, text otherwise. Before, the content type was ignored and all replies
  were parsed as JSON. All replies we need today are objects, so a text still
  leads to an error for these requests, only with a different message.
- JSON with a wrong content type is a bug of the server and has to be fixed
  there.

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

- [ ] Turn the endpoints which only read (`getOrganizations`, `getProjects`,
      `getProjectKey`, `getCrashReport`) into queries. They are mutations,
      because simultaneous queries for the same data do not all get their own
      reply. Before doing that, clear the API state when the session ends, see
      below.
- [ ] `Authenticate.tsx`: use the generated hooks instead of `connectMemfault`
      and `fetchProjectsForOrg`. Read the projects from `currentData`, not from
      `data`, so that the projects of the previous organization are not shown.
- [ ] `cloudEvaluateSlice.ts`: remove `organizations`, `projects`, `status` and
      `message` of `memfault`, because the cache contains them.
- [ ] `TestCrash.tsx`: use `pollingInterval` instead of the polling loop in
      `crashReportEffects.ts`. Set `keepUnusedDataFor: 0`, ignore results while
      `isFetching`, and skip the query after an error, because RTK Query
      continues polling after errors.
- [ ] When the session ends, dispatch `memfaultApi.util.resetApiState()`
      together with `resetMemfault()`. Otherwise the next user could see cached
      data of the previous user.
- [ ] `DeviceRegistration.tsx`: check only the selected organization and
      project, not the access token. The base query fetches a missing token.
- [ ] Combine the three requests for uploading symbols into one endpoint.

## TODO: session

- [ ] Signing out while a token is being fetched: the late reply stores the
      token of the previous user, and the next user would use it. Possible fix:
      abort the running requests when the session is cleared. (No test yet)
- [ ] Signing out while organizations or projects are loading: the late reply
      brings the data of the previous user back. (`it.failing`)
- [ ] A token reply without `access_token` leads to requests with
      `Bearer undefined`. It should be an error. (`it.failing`)
- [ ] Signing in clears the session after the sign-in instead of before it, so
      organizations and projects may be loaded twice.

## TODO: organizations and projects

- [ ] A projects reply without `data` crashes the screen. It should show an
      error. (`it.failing`)
- [ ] Continue stays enabled with the old project while the projects of a newly
      selected organization are loading. (`it.failing`)
- [ ] The same happens if the new organization has no projects. (`it.failing`)
- [ ] Retry after a failed switch loads the projects of the first organization
      instead of the selected one. (`it.failing`)
- [ ] Switching quickly between organizations: a late reply for the previous one
      overwrites the projects of the selected one. (`it.failing`)
- [ ] Only the first page of organizations and projects is loaded. According to
      the Memfault documentation most lists have pages with 20 entries by
      default, but it does not say so for these two endpoints.

## TODO: registration

- [ ] The first project key is used, even if it has a `deactivated_date`.

## TODO: error texts

- [ ] `reportEvaluateError` changes the message of the error, so users see
      internal context like
      `HttpError: [Authenticate / connect] Failed to fetch projects (500)`.
- [ ] Replies without the expected fields lead to texts like
      `TypeError: Cannot read properties of undefined`. They should be a proper
      error. RTK Query also logs them as unhandled errors.
- [ ] Most network errors do not tell which request failed, the text is only
      `Failed to fetch`.

## Tests

Tests marked with `it.failing` describe the correct behaviour. They succeed as
long as the problem exists. After fixing a problem, change `it.failing` to `it`.
