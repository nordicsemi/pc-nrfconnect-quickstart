/*
 * Copyright (c) 2026 Nordic Semiconductor ASA
 *
 * SPDX-License-Identifier: LicenseRef-Nordic-4-Clause
 */

export interface Reply {
    status?: number;
    /** Strings are sent as they are, everything else is sent as JSON. */
    body?: unknown;
    /** By default HTML for strings, JSON for everything else. Null for none. */
    contentType?: string | null;
}

type ReplySource =
    | Reply
    | Error
    | Promise<Reply | Error>
    | ((request: RecordedRequest) => Reply | Error | Promise<Reply | Error>);

export interface RecordedRequest {
    route: RouteName;
    method: string;
    url: string;
    headers: Record<string, string>;
    bytes: Uint8Array;
    text: string;
    aborted: boolean;
}

const API = 'https://api.memfault.com/api/v0';
const PROJECT = `${API}/organizations/[^/]+/projects/[^/]+`;

export const UPLOAD_URL =
    'https://uploads.example.com/symbols/1?signature=a%2Bb&expires=60';

const routes = {
    provision: ['POST', 'https://api.memfault.com/mynordic/me'],
    token: ['POST', 'https://api.memfault.com/mynordic/token'],
    organizations: ['GET', `${API}/organizations`],
    projects: ['GET', `${API}/organizations/[^/]+/projects`],
    projectKey: ['GET', `${PROJECT}/data-routes`],
    registerDevice: ['POST', `${PROJECT}/quickstart/register-device`],
    uploadUrl: ['POST', `${PROJECT}/upload`],
    uploadFile: ['PUT', 'https://uploads.example.com/.*'],
    finalize: ['POST', `${PROJECT}/symbols`],
    crashReport: ['GET', `${API}/quickstart/crash-report\\?.*`],
} as const;

export type RouteName = keyof typeof routes;

const routeNames = Object.keys(routes) as RouteName[];

const findRoute = (method: string, url: string) =>
    routeNames.find(
        name =>
            routes[name][0] === method &&
            new RegExp(`^${routes[name][1]}$`).test(url),
    );

export const org = (name: string, id = 1) => ({
    id,
    name: `Org ${name}`,
    slug: `org-${name}`,
});

export const project = (name: string, id = 1) => ({
    id,
    name: `Project ${name}`,
    slug: `project-${name}`,
});

export const paging = (itemCount: number, totalCount = itemCount) => ({
    item_count: itemCount,
    page: 1,
    page_count: Math.max(1, Math.ceil(totalCount / Math.max(itemCount, 1))),
    per_page: 20,
    total_count: totalCount,
});

const happyReplies = (): Record<RouteName, ReplySource[]> => ({
    provision: [{ status: 204 }],
    token: [
        {
            body: {
                token_type: 'Bearer',
                access_token: 'fresh-token',
                expires_in: 3600,
                scope: 'all',
            },
        },
    ],
    organizations: [{ body: { data: [org('a')] } }],
    projects: [{ body: { data: [project('a')] } }],
    projectKey: [{ body: { data: [{ token: 'project-key' }] } }],
    registerDevice: [{ status: 201, body: { data: {} } }],
    uploadUrl: [
        { body: { data: { upload_url: UPLOAD_URL, token: 'upload-token' } } },
    ],
    uploadFile: [{ status: 200 }],
    finalize: [{ status: 201, body: { data: {} } }],
    crashReport: [{ body: { status: 'waiting', crash: null } }],
});

const toResponse = ({ status = 200, body, contentType }: Reply) => {
    if (body === undefined) {
        return new Response(null, { status });
    }
    const isText = typeof body === 'string';
    const response = new Response(isText ? body : JSON.stringify(body), {
        status,
        headers: {
            'Content-Type':
                contentType ?? (isText ? 'text/html' : 'application/json'),
        },
    });
    if (contentType === null) {
        response.headers.delete('Content-Type');
    }
    return response;
};

// Without this, parsing happens outside of the Jest sandbox and leads to errors
// which are not an `instanceof Error` inside of it
const parseInSandbox = (response: Response) =>
    Object.assign(response, {
        json: async () => JSON.parse(await response.text()),
    });

export const networkError = () => new TypeError('Failed to fetch');

export const deferred = <T>() => {
    let resolve: (value: T) => void = () => {};
    const promise = new Promise<T>(r => {
        resolve = r;
    });
    return { promise, resolve };
};

/**
 * Replaces the global `fetch` and answers every request of the evaluate step.
 * All routes answer successfully unless a test calls `reply`.
 *
 * @returns {object} the functions to control and to inspect the server
 */
export const startFakeServer = () => {
    const originalFetch = global.fetch;
    const replies = happyReplies();
    const requests: RecordedRequest[] = [];
    const unexpected: string[] = [];

    global.fetch = async (input, init) => {
        const request = new Request(input, init);
        const { method, url, signal } = request;
        const route = findRoute(method, url);

        if (!route) {
            unexpected.push(`${method} ${url}`);
            throw networkError();
        }

        const record: RecordedRequest = {
            route,
            method,
            url,
            headers: Object.fromEntries(request.headers.entries()),
            bytes: new Uint8Array(),
            text: '',
            aborted: false,
        };
        requests.push(record);

        const queue = replies[route];
        const source = queue[0];
        if (queue.length > 1) {
            queue.shift();
        }

        record.bytes = new Uint8Array(await request.arrayBuffer());
        record.text = new TextDecoder().decode(record.bytes);

        const aborted = new Promise<never>((_, reject) => {
            const abort = () => {
                record.aborted = true;
                reject(new DOMException('Aborted', 'AbortError'));
            };
            if (signal.aborted) {
                abort();
            }
            signal.addEventListener('abort', abort);
        });

        const reply = await Promise.race([
            typeof source === 'function' ? source(record) : source,
            aborted,
        ]);

        if (reply instanceof Error) {
            // A new one each time, because reporting an error changes it
            throw new TypeError(reply.message);
        }
        return parseInSandbox(toResponse(reply));
    };

    return {
        requests,
        unexpected,
        // Each reply is used once, the last one is used for all further requests
        reply: (route: RouteName, ...sources: ReplySource[]) => {
            replies[route] = sources;
        },
        routes: () => requests.map(({ route }) => route),
        requestsTo: (route: RouteName) =>
            requests.filter(request => request.route === route),
        stop: () => {
            global.fetch = originalFetch;
        },
    };
};

export type FakeServer = ReturnType<typeof startFakeServer>;
