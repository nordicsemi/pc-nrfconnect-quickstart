# RTK Query refactoring: behaviour differences

<!-- lint disable maximum-heading-length -->

Dec 18, 2026

The refactoring from 298160a to 5432bc3 did not keep the behaviour exactly as it
was. Running both versions with the same input confirmed 14 differences. Normal
use and ordinary errors work as before. Three of them are real issues (1, 2
and 8) and should be fixed before merging. One is wrong in both versions (5),
two are improvements (6 and 12), and eight make no practical difference.

## Overview

All 14 differences were confirmed by running both versions, not only by reading.

| #   | Difference                                                           | Verdict       | Do users notice?              | In REFACTORING_NOTES.md?      |
| --- | -------------------------------------------------------------------- | ------------- | ----------------------------- | ----------------------------- |
| 1   | Valid JSON sent with another content type is rejected                | Issue         | Yes, the step fails           | Partly, and described wrongly |
| 2   | The app waits for the whole reply where the status used to be enough | Issue         | Yes, if the connection stalls | No                            |
| 3   | A web page instead of JSON gives another error text                  | Neutral       | Text only                     | Yes                           |
| 4   | An empty reply gives another error text                              | Neutral       | Text only                     | No                            |
| 5   | An unusable upload URL sends the symbol file to the Memfault API     | Wrong in both | Another error                 | No                            |
| 6   | JSON of an unexpected kind is handled differently                    | Better        | Mostly text only              | Partly                        |
| 7   | Characters not allowed in a header or URL give another error text    | Neutral       | Text only                     | No                            |
| 8   | Logs and error reports no longer name the failed request             | Issue         | No, but support does          | Partly                        |
| 9   | Extra message in the developer console                               | Neutral       | No                            | Yes                           |
| 10  | New Redux slice and actions                                          | Neutral       | No                            | No                            |
| 11  | The nickname is read once, not for every attempt                     | Neutral       | No                            | No                            |
| 12  | Unusual failures of the ID token call give another text              | Better        | No, cannot happen in the app  | No                            |
| 13  | Errors are objects of another class                                  | Neutral       | No                            | Partly                        |
| 14  | Requests start a few microtasks later                                | Neutral       | No                            | No                            |

## Fix plan

Only 1, 2, 5 and 8 need a change in the code. The other ten can stay as they
are. The steps are in the order in which they should be done.

### Step 1: tests that describe the old behaviour

- Let the fake server send replies whose body arrives late or never ends.
- Add tests to `api.test.ts`, because these run against both versions:
    - JSON sent as `text/plain` and `text/html` is accepted by all six requests
      that need data.
    - Account, register device, file upload and finalize succeed although the
      body never ends.
    - An error status is shown, and a 401 refreshes the token, although the body
      never ends.
- Done when these tests pass on 298160a and fail on 5432bc3.

### Step 2, for differences 1 and 2: send requests without `fetchBaseQuery`

- **Cause:** both come from RTK’s helper `fetchBaseQuery` and the code around
  it. RTK supports
  [a base query of your own](https://redux-toolkit.js.org/rtk-query/usage/customizing-queries)
  for such cases. A newer RTK would not help, because its current version also
  reads the complete reply.
- **Change:** in `baseQuery.ts`, the function `send` calls `fetch` itself, with
  the rules of the old code:
    - Decide by the status as soon as the headers are there.
    - Read the body only if the request needs data and the status is fine.
    - Parse it as JSON, whatever the content type says.
- **Remove:** `parseByContentType`, `parseException` and the content type
  pattern. Nothing else uses them.
- **Keep:** all endpoints, the token refresh, cancelling, and `asObject`, which
  causes the improvement in difference 6.
- **Side effect:** differences 3, 4 and 7 disappear too.
- **Adapt** the tests that demand the new behaviour:
  `baseQuery.test.ts:169-176, 412` and `memfaultApi.test.ts:108-121`.
- **Alternative:** keep `fetchBaseQuery`, always parse JSON, and give it a
  `fetchFn` that drops bodies nobody needs. This takes more special code, and
  differences 4 and 7 stay.

### Step 3, for difference 8: keep the original stack

- RTK needs plain objects as errors, but a stack is only text. So `toApiError`
  can pass it on, and `toError` can put it in front of its own stack
  (`baseQuery.ts:57-74`).
- The log then shows again whether the token refresh failed, and where the
  request came from. The text for users does not change.
- **Test:** a lost connection during the token request and during the
  organizations request leads to two different log entries.
- The merged groups in App Insights need no fix. The production build shortens
  function names, and they can change with every release. So the old groups were
  not stable either.

### Step 4, for difference 5: check the upload address

- In `requestSymbolUploadUrl` (`memfaultApi.ts:158-175`), stop with a clear
  error if the reply has no complete web address. Then nothing is sent.
- Do not restore the old behaviour, because it reported success for an empty
  address.
- **Test:** a missing, `null`, empty or relative address leads to an error,
  without a file upload and without finalizing.
- This step changes behaviour on purpose, so it can also be a separate pull
  request.

### Step 5: notes and test descriptions

- Correct `REFACTORING_NOTES.md` as listed below. Add the differences that stay:
  5, 6 and 9 to 14.
- Say in `test/fakeServer.ts` that Chromium words the error for empty replies
  differently than the tests.

### Step 6: repeat the comparison

- Run old and new code in Electron with the same replies again. Only 5, 6 and 9
  to 14 may still differ.

### Not part of this fix

- A time limit for requests. Neither version has one, so a reply that never
  starts still leaves the spinner forever.
- Naming the failed request in the text for users, for example “Failed to fetch
  organizations” instead of only “Failed to fetch”.

## Differences users can notice

File names are relative to `src/features/flows/nRF54L15/evaluate/`. “Old” is
298160a, “new” is 5432bc3. RTK files are in
`node_modules/@reduxjs/toolkit/src/query/`.

### 1. Valid JSON sent with another content type is rejected

- **Old:** every reply was parsed as JSON. The `Content-Type` header was ignored
  (`api.ts:126, 146, 212, 230, 251, 318`).
- **New:** a reply is only parsed if the header is missing or says JSON.
  Anything else becomes text and then an error (`baseQuery.ts:84-106`).
- **Trigger:** the server, a proxy or a gateway sends correct JSON as
  `text/plain`, `text/json`, `text/html` or `application/octet-stream`.
- **Affected:** the token (also its refresh after a 401), organizations,
  projects, the project key, the upload URL and the crash report.
- **Users see:** before, everything worked. Now sign-in, registration or the
  crash step stops with
  `Error: [Authenticate / connect] Expected an object, but received text`.
- **In the notes:** listed as an intended change, but with the claim that only
  the message differs. That is wrong, because these replies worked before.
- **How likely:** low today. It takes a change on the server, or a proxy or
  gateway that sets another content type than `application/json`.

**Verdict: issue.** Correct data is refused and nothing is gained, because all
six requests need data and none can use a text. Today it is probably invisible:
the real API sent `application/json` for the crash report and for a refused
organizations request.

### 2. The app waits for the whole reply where the status used to be enough

- **Old:** four requests only looked at the status: account, register device,
  file upload and finalize. The same was true for every error reply
  (`api.ts:104, 286, 332, 371`).
- **New:** RTK always reads a copy of the complete reply first
  (`fetchBaseQuery.ts:292-311`).
- **Trigger:** the connection is slow or stalls after the headers.
- **Users see:** when the rest of a reply came 700 ms after the headers, the
  upload step took 708 ms instead of 4 ms. If the rest never comes, the spinner
  stays and there is no Retry. After a 401 the token is not refreshed either.
- **Limits:** when the connection finally dies, the app continues correctly. The
  old code had the same endless spinner if a reply stalled before its headers,
  so the new code adds cases but not a new kind of problem.
- **In the notes:** not mentioned.

**Verdict: issue, but rare.** The two real replies that were checked are tiny
(20 and 108 bytes), so they arrive together with their headers. If it does
happen, the user can only go back. The waiting has no advantage.

### 3. A web page instead of JSON gives another error text

- **Trigger:** a login page or a gateway answers with status 200 and HTML.
- **Old:**
  `SyntaxError: [Authenticate / connect] Unexpected token '<', "<!DOCTYPE "... is not valid JSON`
- **New:**
  `Error: [Authenticate / connect] Expected an object, but received text`
- Both versions stop at the same step with the same buttons
  (`baseQuery.ts:101-106`).
- **In the notes:** documented.

**Verdict: neutral.** Both texts are hard to understand for users. The old one
helped support slightly more, because it showed that a web page came back. Step
2 of the fix plan restores it.

### 4. An empty reply gives another error text

- **Trigger:** status 204 or an empty body where data is needed.
- **Old:**
  `SyntaxError: [...] Failed to execute 'json' on 'Response': Unexpected end of JSON input`.
  This was the text in 47 of 50 runs. Chromium leaves out the first part if the
  end of the reply arrives late.
- **New:** always `SyntaxError: [...] Unexpected end of JSON input`, or the text
  of difference 3 if the content type is not JSON (`baseQuery.ts:87-93`).
- **In the notes:** not mentioned. The tests expect the new text as if it were
  the old one (`test/failures.ts:67-81`).

**Verdict: neutral.** The new text is shorter and always the same. Only the
claim of the tests that nothing changed is wrong.

### 5. An unusable upload URL sends the symbol file to the Memfault API

- **Trigger:** the reply to the upload request has no `upload_url`, or it is
  empty or a relative path.
- **Old:** the address was resolved against the page of the app. That failed on
  the computer itself with `TypeError: [...] Failed to fetch`. With an empty
  address, Electron accepted the request to its own page, so the registration
  reported success without an upload.
- **New:** RTK adds the API address (`utils/joinUrls.ts:13-25`, called with
  `memfaultApi.ts:182`). The app sends `PUT https://api.memfault.com/api/v0`
  with the ELF file as body and without a token.
- **Users see:** `Error: [...] Failed to upload symbol file (404)`. The 404 came
  from the test server, the real one may answer differently.
- **In the notes:** not mentioned.

**Verdict: wrong in both versions.** The new code is better for an empty
address, because it no longer reports success without an upload. But it sends a
2.4 MB file to the wrong address. Nothing confidential leaks, because this is
the symbol file of the sample firmware that comes with the app. Memfault
[documents a signed upload address](https://docs.memfault.com/api/prepare-upload-basic-auth),
so this needs a faulty reply from the server.

### 6. JSON of an unexpected kind is handled differently

- **Trigger:** the reply is `null`, has no `data`, or is only a JSON string such
  as `"text"`.
- **Text:** for `null`,
  `Cannot destructure property 'data' of '(intermediate value)' as it is null`
  becomes `... of 'asObject(...)' as it is null`. In the production build the
  name is shortened, for example to `R0(...)`.
- **Behaviour, only for a JSON string:**
    - Crash report: the old code kept polling, the new code stops with an error.
    - Token: the old code went on with `Bearer undefined`, the new code shows an
      error.
    - Projects: the old code crashed the screen, the new code shows an error.
- **In the notes:** only “a text instead of an object” is mentioned.

**Verdict: better, keep it.** A reply that is only a string now leads to an
error. Before, the app polled forever, sent `Bearer undefined` or crashed the
screen. The other wording for `null` is neither better nor worse.

### 7. Characters not allowed in a header or URL give another error text

- **Trigger:** a token with a line break or with characters outside Latin-1, or
  an invalid upload URL like `https://`.
- **Old:**
  `TypeError: [...] Failed to execute 'fetch' on 'Window': Invalid value`
- **New:** `TypeError: [...] Failed to construct 'Headers': Invalid value`
- Both fail before anything is sent (`fetchBaseQuery.ts:232, 267`).
- **In the notes:** not mentioned.

**Verdict: neutral.** Only the wording of an error changes, and normal tokens
and addresses never cause it.

## Differences only developers can see

### 8. Logs and error reports no longer name the failed request

- **Old:** the first stack line was the function which sent the request, for
  example `fetchOrganizations` or `postRegisterDevice`.
- **New:** it is always `toError` (`baseQuery.ts:57-65`, called in
  `memfaultApi.ts:304`).
- **Trigger:** any failed request.
- **Effect 1:** if the connection fails while fetching the token or while
  fetching the organizations, message and stack are now identical. A log no
  longer tells which of the two failed.
- **Effect 2:** eight different failures gave at least 7 combinations of error
  type and first stack line before, and 3 now. App Insights usually groups
  errors by these two.
- **Effect 3:** for network and parsing errors, the first line of the stack no
  longer contains the context such as `[Authenticate / connect]`. The message
  above it still does.
- **In the notes:** only the changed stack is mentioned, not what it means for
  logs and reports.

**Verdict: issue for support.** The error box in the app asks users to provide
the log. After a lost connection, that log no longer says whether the token or
the organizations failed.

### 9. Extra message in the developer console

- **Trigger:** a reply which cannot be used, as in differences 1, 3 and 6. The
  token and the crash report do not cause it.
- **New:** RTK prints
  `An unhandled error occurred processing a request for the endpoint "..."`
  (`core/buildThunks.ts:438-449`). It only appears in the console, not in the
  log file of the app.
- **In the notes:** documented, but described as a log entry.

**Verdict: neutral.** After step 2 of the fix plan it only appears for replies
as in difference 6.

### 10. New Redux slice and actions

- **New:** the store has a slice `memfaultApi` (`src/app/store.ts:34, 43`). In
  589 checked cases it only held settings of RTK. It never kept a request,
  reply, error or token.
- The new actions carry the project key, the upload URL with its token and the
  complete ELF file. This is only visible in Redux DevTools.
- **In the notes:** not mentioned.

**Verdict: neutral.** This comes with RTK Query. If the reading endpoints become
queries later, the store will keep their replies. Then they must be cleared on
sign-out, as the notes already say.

### 11. The nickname is read once, not for every attempt

- **Trigger:** registering the device is answered with 401, and the nickname
  changes while the token is refreshed.
- **Old:** the second attempt sent the new nickname
  (`registrationEffects.ts:98-100` at 298160a). **New:** it repeats the first
  one (`registrationEffects.ts:92-93`).
- The app sets the nickname several steps earlier, so this cannot happen by
  using the app alone.
- **In the notes:** not mentioned.

**Verdict: neutral.** A second attempt that repeats the same request is what one
would expect.

### 12. Unusual failures of the ID token call give another text

- **Trigger:** `auth.getIdToken()` fails with something that is not a normal
  error, such as a plain string.
- **Old:** `"plain text"`. **New:**
  `Error: [Authenticate / connect] "plain text"`.
- The call goes through Electron, which always reports a normal error. So this
  should not happen in the app. That part was only checked by reading.
- **In the notes:** not mentioned.

**Verdict: better, but without effect.** The text now always contains the
context.

### 13. Errors are objects of another class

- All request errors are now `RequestError` objects instead of `HttpError`,
  `TypeError` or `SyntaxError` (`baseQuery.ts:46-55`). Their names are the same.
  The error of a failed file upload also has a `status` now.
- No other code in the app looks at the class or at `status`.
- **In the notes:** they say that a new `Error` has to be created, but not that
  its class changes.

**Verdict: neutral.** New code should check the name of an error, not its class.

### 14. Requests start a few microtasks later

- The old code called `fetch` immediately, the new code after a few internal
  steps of RTK. If two registrations start in the same moment, both first set
  their state and then send.
- The order of all state changes of a single run is the same.
- **In the notes:** not mentioned.

**Verdict: neutral.** It has no effect.

## What stayed the same

These were compared by running both versions, and no difference was found:

- **Requests:** address, method, headers and body, also for an 8 MB file,
  redirects and special characters in organization names or serial numbers.
- **Error statuses** from 400 to 503: same texts, same screens, same buttons.
- **401:** one refresh and one retry. The same for a second 401 and for a
  failing refresh.
- **409:** accepted only when finalizing the symbol file, also after a 401.
- **Network errors:** no connection, unknown host, and connections that die
  inside the reply.
- **Polling:** the next request starts 5 s after the previous reply, in both
  versions.
- **Leaving the crash screen:** the request is cancelled, the server sees the
  connection close, and no error is shown.
- **Signing out, signing in as someone else, switching the organization or
  leaving the screen** while a request is running, each with a good reply, a 401
  and a 500.
- **Simultaneous requests and late replies.** The existing bugs are still there,
  as intended.
- **Order of state changes** and the contents of the existing slices.
- **61 unusual replies**, such as missing dates, slugs or crash frames.

## Tests

The tests cannot tell the two versions apart. The 742 shared tests of 5432bc3
also pass on the old code, with `test/apiClient.ts` from b6bc517. All 829 tests
pass on the new code.

**No expectation changed after b6bc517.** The nine test files from that commit
are unchanged. Only their helpers changed: `fakeServer.ts`, `failures.ts` and
`apiClient.ts`.

The fake server hides these differences:

| Hidden | Why                                                                                                                                |
| ------ | ---------------------------------------------------------------------------------------------------------------------------------- |
| 1      | JSON with another content type is only tested in `baseQuery.test.ts:169-176`, which expects the new behaviour                      |
| 2      | Every reply is complete at once                                                                                                    |
| 4      | `parseInSandbox` (`test/fakeServer.ts:123-128`, added in 2112cfe) replaces `response.json()` with the same steps the new code uses |
| 5      | The upload URL is always valid                                                                                                     |
| 8, 9   | Stack traces and console errors are not checked                                                                                    |

- Five tests in `memfaultApi.test.ts:108-121` fail on the old code, because they
  expect the new text of difference 3.
- `errorTexts.test.tsx` says it protects the complete error texts. It leaves out
  web pages and `null`, and it expects the new text for empty replies.
- The fake sign-in hides nothing that can happen in the app.

## Corrections for REFACTORING_NOTES.md

- **Line 3:** “The refactoring keeps the behaviour exactly as it is.” This is
  not true, see the overview.
- **Lines 49-50:** “a text still leads to an error for these requests, only with
  a different message”. JSON sent as text worked before and fails now.
- **Lines 58-60:** the effect on logs and error reports is missing, see
  difference 8.
- **Line 129:** lists “Most network errors do not tell which request failed” as
  an old problem. The old log did tell, through the stack.
- **Not mentioned at all:** differences 2, 4, 5, 7, 10, 11, 12 and 14.

## How both versions were compared

Both versions ran in Electron 43.8.6, the version inside nRF Connect for Desktop
5.4.1, with the window settings of the launcher. The real screens talked to a
local server in place of `api.memfault.com`, and no request left the computer.
Sign-in, device access and the sending of error reports were replaced by
stand-ins.

Of 868 cases per version, 684 gave the same result. The 14 differences explain
all other 184. The results were the same with production builds (807 cases) and
over HTTP/2 (589 cases).

## Not verified

- The content types of real replies that need a login. Without login, the API
  sent JSON with the right content type on 18 December 2026.
- A real sign-in, a real nRF54L15 DK, the mobile app, and an upload to the real
  storage server.
- The complete app inside the launcher.
- Other launcher versions (the app allows 5.4.0 and later), Windows and Linux.
- How App Insights groups the new reports. Only the data which the app would
  send was compared.
