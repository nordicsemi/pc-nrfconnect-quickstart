/*
 * Copyright (c) 2026 Nordic Semiconductor ASA
 *
 * SPDX-License-Identifier: LicenseRef-Nordic-4-Clause
 */

import React from 'react';
import { telemetry } from '@nordicsemiconductor/pc-nrfconnect-shared';
import { act, fireEvent, screen } from '@testing-library/react';

import { setFlow } from '../../../flow/flowSlice';
import {
    getAccessToken,
    setAccessToken,
} from '../../../memfault/memfaultSlice';
import {
    conflict,
    failures,
    refreshFailures,
    unauthorized,
    unusableReplies,
} from '../../../memfault/test/failures';
import {
    changeAuthStatus,
    inMain as auth,
    setAuthStatus,
} from '../../../memfault/test/fakeAuth';
import {
    deferred,
    type FakeServer,
    org,
    paging,
    project,
    type RecordedRequest,
    type Reply,
} from '../../../memfault/test/fakeServer';
import Authenticate from './Authenticate';
import {
    CloudSubStep,
    getMemfault,
    getRegistration,
    getSubStep,
    setRegistration,
    setSubStep,
} from './cloudEvaluateSlice';
import {
    button,
    createTestStore,
    queryButton,
    renderWithStore,
    settle,
    setupWorld,
    type Store,
    teardownWorld,
} from './test/setup';

jest.mock('@nordicsemiconductor/pc-nrfconnect-shared/ipc/auth', () =>
    jest.requireActual('../../../memfault/test/fakeAuth'),
);
jest.mock('./device');
jest.mock('../../../device/deviceLib');

const LOADING = 'Loading organizations and projects…';

let server: FakeServer;
let errorReports: () => string[];
let store: Store;

beforeEach(() => {
    ({ server, errorReports } = setupWorld());
    store = createTestStore();
    store.dispatch(setSubStep(CloudSubStep.AUTHENTICATE));
    setAuthStatus('signedIn');
});

afterEach(() => {
    teardownWorld(server);
});

const open = async () => {
    const view = renderWithStore(<Authenticate />, store);
    await settle();
    return view;
};

const click = async (element: HTMLElement) => {
    fireEvent.click(element);
    await settle();
};

const dropdown = (label: string) => {
    // eslint-disable-next-line testing-library/no-node-access -- the dropdown has no accessible name
    const container = screen.getByText(label).parentElement!;
    // eslint-disable-next-line testing-library/no-node-access -- see above
    const [selected, ...items] = container.querySelectorAll('button');
    return {
        selected: selected.textContent,
        items: items.map(item => item.textContent),
        select: (name: string) =>
            click(items.find(item => item.textContent === name)!),
    };
};

const selection = () => {
    const { selectedOrgSlug, selectedProjectSlug } = getMemfault(
        store.getState(),
    );
    return [selectedOrgSlug, selectedProjectSlug];
};

const replyWithProjectsOf =
    (projects: Record<string, ReturnType<typeof project>[]>) =>
    ({ url }: RecordedRequest): Reply => {
        const slug = /organizations\/([^/]+)\/projects/.exec(url)![1];
        return { body: { data: projects[slug] } };
    };

const useTwoOrganizations = () => {
    server.reply('organizations', {
        body: { data: [org('a', 1), org('b', 2)] },
    });
    server.reply(
        'projects',
        replyWithProjectsOf({
            'org-a': [project('a1'), project('a2')],
            'org-b': [project('b1'), project('b2')],
        }),
    );
};

const expectErrorScreen = (message: string) => {
    expect(screen.getByText(message, { exact: false })).toBeInTheDocument();
    expect(button('Skip')).toBeEnabled();
    expect(button('Retry')).toBeEnabled();
    expect(queryButton('Continue')).not.toBeInTheDocument();
};

const expectReady = () => {
    expect(screen.queryByText(LOADING)).not.toBeInTheDocument();
    expect(button('Continue')).toBeEnabled();
    expect(queryButton('Retry')).not.toBeInTheDocument();
};

describe('loading organizations and projects', () => {
    it('sends the requests in order and selects the first entries', async () => {
        useTwoOrganizations();
        await open();

        expect(server.routes()).toEqual([
            'provision',
            'token',
            'organizations',
            'projects',
        ]);
        expect(
            server.requests.map(({ headers }) => headers.authorization),
        ).toEqual([
            'Bearer id-token',
            'Bearer id-token',
            'Bearer fresh-token',
            'Bearer fresh-token',
        ]);
        expect(dropdown('Organization')).toMatchObject({
            selected: 'Org a',
            items: ['Org a', 'Org b'],
        });
        expect(dropdown('Project')).toMatchObject({
            selected: 'Project a1',
            items: ['Project a1', 'Project a2'],
        });
        expect(selection()).toEqual(['org-a', 'project-a1']);
        expectReady();
        expect(errorReports()).toEqual([]);
    });

    it.each(['provision', 'token', 'organizations', 'projects'] as const)(
        'is not finished while waiting for: %s',
        async route => {
            const reply = deferred<Reply>();
            server.reply(route, reply.promise);
            await open();

            expect(button('Continue')).toBeDisabled();

            reply.resolve(
                {
                    provision: { status: 204 },
                    token: { body: { access_token: 'fresh-token' } },
                    organizations: { body: { data: [org('a')] } },
                    projects: { body: { data: [project('a')] } },
                }[route],
            );
            await settle();

            expectReady();
        },
    );

    it('shows that it is loading', async () => {
        const reply = deferred<Reply>();
        server.reply('organizations', reply.promise);
        await open();

        expect(screen.getByText(LOADING)).toBeInTheDocument();

        reply.resolve({ body: { data: [org('a')] } });
        await settle();

        expect(screen.queryByText(LOADING)).not.toBeInTheDocument();
    });

    it('uses the stored token', async () => {
        store.dispatch(setAccessToken('stored-token'));
        await open();

        expect(server.routes()).toEqual([
            'provision',
            'organizations',
            'projects',
        ]);
        expect(server.requests[1].headers.authorization).toBe(
            'Bearer stored-token',
        );
        expectReady();
    });

    it('refreshes an expired token', async () => {
        store.dispatch(setAccessToken('expired-token'));
        server.reply(
            'organizations',
            { status: 401 },
            { body: { data: [org('a')] } },
        );
        await open();

        expect(server.routes()).toEqual([
            'provision',
            'organizations',
            'token',
            'organizations',
            'projects',
        ]);
        expectReady();
        expect(errorReports()).toEqual([]);
    });

    it('refreshes a token which expires before loading the projects', async () => {
        server.reply(
            'projects',
            { status: 401 },
            { body: { data: [project('a')] } },
        );
        await open();

        expect(server.requestsTo('token')).toHaveLength(2);
        expect(server.requestsTo('organizations')).toHaveLength(1);
        expectReady();
    });
});

describe('payloads', () => {
    const orgs = [...Array(20).keys()].map(i => org(`${i}`, i));
    const projects = [...Array(20).keys()].map(i => project(`${i}`, i));

    it.each([
        ['one entry without paging', 1, undefined],
        ['one entry with paging', 1, paging(1)],
        ['many entries without paging', 20, undefined],
        ['many entries with paging', 20, paging(20)],
        // Documents the current behaviour: further pages are not loaded
        ['the first of several pages', 20, paging(20, 45)],
    ])('shows %s', async (_, count, pagingInfo) => {
        server.reply('organizations', {
            body: { data: orgs.slice(0, count), paging: pagingInfo },
        });
        server.reply('projects', {
            body: { data: projects.slice(0, count), paging: pagingInfo },
        });
        await open();

        expect(dropdown('Organization').items).toEqual(
            orgs.slice(0, count).map(({ name }) => name),
        );
        expect(dropdown('Project').items).toEqual(
            projects.slice(0, count).map(({ name }) => name),
        );
        expect(server.requestsTo('organizations')).toHaveLength(1);
        expect(server.requestsTo('projects')).toHaveLength(1);
        expectReady();
    });

    it.each([
        ['without paging', undefined],
        ['with paging', paging(0)],
    ])('reports if there are no organizations, %s', async (_, pagingInfo) => {
        server.reply('organizations', {
            body: { data: [], paging: pagingInfo },
        });
        await open();

        expectErrorScreen('No organizations found for this account');
        expect(server.requestsTo('projects')).toHaveLength(0);
        expect(errorReports()).toHaveLength(1);
    });

    it.each([
        ['without paging', undefined],
        ['with paging', paging(0)],
    ])('cannot continue without projects, %s', async (_, pagingInfo) => {
        server.reply('projects', { body: { data: [], paging: pagingInfo } });
        await open();

        expect(dropdown('Organization').selected).toBe('Org a');
        expect(dropdown('Project')).toMatchObject({ selected: '', items: [] });
        expect(
            screen.getByText('No projects found for this organization'),
        ).toBeInTheDocument();
        expect(button('Continue')).toBeDisabled();
        expect(queryButton('Retry')).not.toBeInTheDocument();
        expect(errorReports()).toEqual([]);
    });

    it.each([
        ['missing', {}],
        ['null', { data: null }],
    ])('reports if data of the organizations is %s', async (_, body) => {
        server.reply('organizations', { body });
        await open();

        expect(button('Retry')).toBeEnabled();
        expect(button('Skip')).toBeEnabled();
        expect(errorReports()).toHaveLength(1);
    });

    it.each([
        ['missing', {}],
        ['null', { data: null }],
    ])('reports if data of the projects is %s', async (_, body) => {
        server.reply('projects', { body }, { body: { data: [project('a')] } });
        await open();

        expectErrorScreen('No projects found for this organization');
        expect(errorReports()).toHaveLength(1);

        await click(button('Retry'));

        expectReady();
        expect(server.requestsTo('projects')).toHaveLength(2);
        expect(server.requestsTo('organizations')).toHaveLength(1);
    });
});

describe('failures', () => {
    const messages = {
        provision: 'Failed to obtain your Memfault account',
        token: 'Failed to obtain Memfault access token',
        organizations: 'Failed to fetch organizations',
        projects: 'Failed to fetch projects',
    };
    const routes = Object.keys(messages) as (keyof typeof messages)[];

    const expectFailure = (
        route: keyof typeof messages,
        reply: Reply | Error,
        detail: string,
    ) => {
        expectErrorScreen(
            reply instanceof Error ? detail : `${messages[route]} ${detail}`,
        );
        expect(errorReports()).toHaveLength(1);
        expect(errorReports()[0]).toContain('[Authenticate');
        expect(errorReports()[0]).toContain(detail);
    };

    describe.each(routes)('%s', route => {
        it.each([...failures, conflict])(
            'shows an error on %s',
            async (_, reply, detail) => {
                server.reply(route, reply);
                await open();

                expectFailure(route, reply, detail);
                expect(server.requestsTo(route)).toHaveLength(1);
                expect(server.routes().at(-1)).toBe(route);
            },
        );

        it('shows an error on status 401', async () => {
            server.reply(route, unauthorized[1]);
            await open();

            expectFailure(route, unauthorized[1], unauthorized[2]);
            // Only the projects are requested with a token which was already stored
            expect(server.requestsTo(route)).toHaveLength(
                route === 'projects' ? 2 : 1,
            );
        });

        it('recovers with Retry', async () => {
            server.reply(
                route,
                { status: 500 },
                {
                    provision: { status: 204 },
                    token: { body: { access_token: 'fresh-token' } },
                    organizations: { body: { data: [org('a')] } },
                    projects: { body: { data: [project('a')] } },
                }[route],
            );
            await open();
            await click(button('Retry'));

            expectReady();
            expect(selection()).toEqual(['org-a', 'project-a']);
            expect(errorReports()).toHaveLength(1);
        });

        it('shows the error again if Retry fails', async () => {
            server.reply(route, { status: 500 }, { status: 503 });
            await open();
            await click(button('Retry'));

            expectErrorScreen(`${messages[route]} (503)`);
            expect(errorReports()).toHaveLength(2);
        });
    });

    it('Retry does not provision the account again if the organizations failed', async () => {
        server.reply(
            'organizations',
            { status: 500 },
            { body: { data: [] } },
            { body: { data: [org('a')] } },
        );
        await open();
        await click(button('Retry'));
        expectErrorScreen('No organizations found for this account');
        await click(button('Retry'));

        expectReady();
        expect(server.requestsTo('organizations')).toHaveLength(3);
        expect(server.requestsTo('provision')).toHaveLength(1);
    });

    it('Retry does not load the organizations again if the projects failed', async () => {
        server.reply(
            'projects',
            { status: 500 },
            { body: { data: [project('a')] } },
        );
        await open();
        await click(button('Retry'));

        expect(server.requestsTo('projects')).toHaveLength(2);
        expect(server.requestsTo('organizations')).toHaveLength(1);
    });

    describe.each(['token', 'organizations', 'projects'] as const)(
        'unusable reply to %s',
        route => {
            it.each(unusableReplies)(
                'shows an error on %s',
                async (_, reply) => {
                    server.reply(route, reply);
                    await open();

                    expect(button('Retry')).toBeEnabled();
                    expect(button('Skip')).toBeEnabled();
                    expect(errorReports()).toHaveLength(1);
                },
            );
        },
    );

    it.each(refreshFailures)(
        'shows an error if refreshing the token fails with %s',
        async (_, reply, detail) => {
            store.dispatch(setAccessToken('expired-token'));
            server.reply('organizations', { status: 401 });
            server.reply('token', reply);
            await open();

            expectFailure('token', reply, detail);
        },
    );

    it('shows an error if there is no ID token', async () => {
        auth.getIdToken.mockResolvedValue({
            status: false,
            error: 'No session',
        });
        await open();

        expectErrorScreen('No session');
        expect(server.requests).toHaveLength(0);
        expect(errorReports()).toHaveLength(1);
    });

    it.each(['organizations', 'projects'] as const)(
        'Retry shows that the %s are loading and reports the same error again',
        async route => {
            const reply = deferred<Reply>();
            server.reply(route, { status: 500 }, reply.promise);
            await open();
            await click(button('Retry'));

            expect(screen.getByText(LOADING)).toBeInTheDocument();
            expect(button('Continue')).toBeDisabled();
            expect(queryButton('Retry')).not.toBeInTheDocument();

            reply.resolve({ status: 500 });
            await settle();

            expectErrorScreen('(500)');
            expect(errorReports()).toHaveLength(2);
        },
    );

    it.each(['organizations', 'projects'] as const)(
        'the user can sign out if the %s failed',
        async route => {
            server.reply(route, { status: 500 });
            await open();

            expect(screen.getByText('Test User')).toBeInTheDocument();
            expect(button('Sign out')).toBeEnabled();
            expect(screen.queryByText('Project')).not.toBeInTheDocument();
        },
    );

    it('returning after a failure tries again', async () => {
        server.reply(
            'projects',
            { status: 500 },
            { body: { data: [project('a')] } },
        );
        const view = await open();
        view.unmount();
        await open();

        expectReady();
        expect(selection()).toEqual(['org-a', 'project-a']);
    });

    it('can be skipped', async () => {
        server.reply('organizations', { status: 500 });
        await open();
        await click(button('Skip'));

        expect(getSubStep(store.getState())).toBe(
            CloudSubStep.DEVICE_REGISTRATION,
        );
    });
});

describe('switching the organization', () => {
    beforeEach(useTwoOrganizations);

    it('loads and selects the projects of the new one', async () => {
        await open();
        await dropdown('Organization').select('Org b');

        expect(server.requestsTo('projects').at(-1)!.url).toContain('/org-b/');
        expect(server.requestsTo('organizations')).toHaveLength(1);
        expect(dropdown('Organization').selected).toBe('Org b');
        expect(dropdown('Project')).toMatchObject({
            selected: 'Project b1',
            items: ['Project b1', 'Project b2'],
        });
        expect(selection()).toEqual(['org-b', 'project-b1']);
        expectReady();
    });

    it('can be switched back', async () => {
        await open();
        await dropdown('Organization').select('Org b');
        await dropdown('Organization').select('Org a');

        expect(dropdown('Project').items).toEqual(['Project a1', 'Project a2']);
        expect(selection()).toEqual(['org-a', 'project-a1']);
        expectReady();
    });

    it('keeps a project which exists in both', async () => {
        server.reply(
            'projects',
            replyWithProjectsOf({
                'org-a': [project('a1'), project('shared')],
                'org-b': [project('b1'), project('shared')],
            }),
        );
        await open();
        await dropdown('Project').select('Project shared');
        await dropdown('Organization').select('Org b');

        expect(selection()).toEqual(['org-b', 'project-shared']);
        expect(dropdown('Project').selected).toBe('Project shared');
    });

    it('resets the registration', async () => {
        await open();
        act(() => {
            store.dispatch(setRegistration({ status: 'success' }));
        });
        await dropdown('Organization').select('Org b');

        expect(getRegistration(store.getState()).status).toBe('idle');
    });

    it('resets the registration also when switching the project', async () => {
        await open();
        act(() => {
            store.dispatch(setRegistration({ status: 'success' }));
        });
        await dropdown('Project').select('Project a2');

        expect(selection()).toEqual(['org-a', 'project-a2']);
        expect(getRegistration(store.getState()).status).toBe('idle');
        expect(server.requestsTo('projects')).toHaveLength(1);
    });

    it('refreshes an expired token', async () => {
        await open();
        server.reply(
            'projects',
            { status: 401 },
            { body: { data: [project('b1')] } },
        );
        await dropdown('Organization').select('Org b');

        expect(server.requestsTo('token')).toHaveLength(2);
        expect(selection()).toEqual(['org-b', 'project-b1']);
        expectReady();
    });

    it.each([...failures, conflict, unauthorized])(
        'shows an error on %s',
        async (_, reply, detail) => {
            await open();
            server.reply('projects', reply);
            await dropdown('Organization').select('Org b');

            expectErrorScreen(detail);
            expect(errorReports()).toHaveLength(1);
            expect(errorReports()[0]).toContain('[Authenticate');
        },
    );

    it.each(unusableReplies)('shows an error on %s', async (_, reply) => {
        await open();
        server.reply('projects', reply);
        await dropdown('Organization').select('Org b');

        expect(button('Retry')).toBeEnabled();
        expect(errorReports()).toHaveLength(1);
    });

    it('cannot continue if the new one has no projects', async () => {
        server.reply(
            'projects',
            replyWithProjectsOf({ 'org-a': [project('a1')], 'org-b': [] }),
        );
        await open();
        await dropdown('Organization').select('Org b');

        expect(dropdown('Project').items).toEqual([]);
        expect(button('Continue')).toBeDisabled();

        await dropdown('Organization').select('Org a');

        expect(
            screen.queryByText('No projects found for this organization'),
        ).not.toBeInTheDocument();
        expectReady();
    });

    it('cannot continue while the projects are loading', async () => {
        await open();
        server.reply('projects', deferred<Reply>().promise);
        await dropdown('Organization').select('Org b');

        expect(button('Continue')).toBeDisabled();
        expect(screen.getByText(LOADING)).toBeInTheDocument();
        expect(dropdown('Organization')).toMatchObject({
            selected: 'Org b',
            items: ['Org a', 'Org b'],
        });
        expect(dropdown('Project').items).toEqual([]);
    });

    it('Retry loads the projects of the selected one', async () => {
        await open();
        server.reply(
            'projects',
            { status: 500 },
            replyWithProjectsOf({
                'org-a': [project('a1')],
                'org-b': [project('b1')],
            }),
        );
        await dropdown('Organization').select('Org b');
        await click(button('Retry'));

        expect(selection()).toEqual(['org-b', 'project-b1']);
    });

    it('ignores a late reply for the previous one', async () => {
        server.reply('organizations', {
            body: { data: [org('a', 1), org('b', 2), org('c', 3)] },
        });
        await open();
        const lateReply = deferred<Reply>();
        server.reply('projects', lateReply.promise, {
            body: { data: [project('c1')] },
        });
        await dropdown('Organization').select('Org b');
        await dropdown('Organization').select('Org c');
        lateReply.resolve({ body: { data: [project('b1')] } });
        await settle();

        expect(dropdown('Organization').selected).toBe('Org c');
        expect(dropdown('Project').items).toEqual(['Project c1']);
    });
});

describe('session', () => {
    const signInWithLauncher = () => {
        auth.startSignIn.mockImplementation(() => {
            changeAuthStatus('signingIn');
            changeAuthStatus('signedIn');
            return Promise.resolve({ status: true, data: null });
        });
    };
    const signInButton = () =>
        button('myNordic logo Sign in with myNordic to register your device');

    it.each(['signedOut', 'signingIn', 'interactionRequired'] as const)(
        'sends no requests in state %s',
        async status => {
            setAuthStatus(status);
            await open();

            expect(server.requests).toHaveLength(0);
            expect(button('Continue')).toBeDisabled();
        },
    );

    it('tells if the session has expired', async () => {
        setAuthStatus('interactionRequired');
        await open();

        expect(
            screen.getByText('Your session has expired. Sign in again.'),
        ).toBeInTheDocument();
    });

    it('loads the data after signing in', async () => {
        setAuthStatus('signedOut');
        signInWithLauncher();
        await open();
        await click(signInButton());

        expect(screen.getByText('Test User')).toBeInTheDocument();
        expect(selection()).toEqual(['org-a', 'project-a']);
        expectReady();
        expect(errorReports()).toEqual([]);
    });

    it('shows an error if signing in fails', async () => {
        setAuthStatus('signedOut');
        auth.startSignIn.mockResolvedValue({
            status: false,
            error: 'Sign-in failed',
        });
        await open();
        await click(signInButton());

        expect(screen.getByText('Sign-in failed')).toBeInTheDocument();
        expect(server.requests).toHaveLength(0);
        expect(errorReports()).toHaveLength(1);
    });

    it('shows an error if signing in throws', async () => {
        setAuthStatus('signedOut');
        auth.startSignIn.mockRejectedValue(new Error('No launcher'));
        await open();
        await click(signInButton());

        expect(
            screen.getByText('No launcher', { exact: false }),
        ).toBeInTheDocument();
        expect(server.requests).toHaveLength(0);
        expect(errorReports()).toHaveLength(1);
    });

    it('can be cancelled', async () => {
        setAuthStatus('signedOut');
        const result = deferred<{ status: false; error: string }>();
        auth.startSignIn.mockImplementation(() => {
            changeAuthStatus('signingIn');
            return result.promise;
        });
        auth.cancelSignIn.mockImplementation(() => {
            changeAuthStatus('signedOut');
            result.resolve({ status: false, error: 'Cancelled' });
            return Promise.resolve({ status: true, data: null });
        });
        await open();
        await click(signInButton());
        await click(button('Cancel'));

        expect(auth.cancelSignIn).toHaveBeenCalledTimes(1);
        expect(signInButton()).toBeEnabled();
        expect(server.requests).toHaveLength(0);
    });

    const signOutWithLauncher = () => {
        auth.singleSignOut.mockImplementation(() => {
            changeAuthStatus('signingOut');
            changeAuthStatus('signedOut');
            return Promise.resolve({ status: true, data: null });
        });
    };

    it('clears everything when signing out', async () => {
        signOutWithLauncher();
        await open();
        await click(button('Sign out'));

        expect(selection()).toEqual([undefined, undefined]);
        expect(getAccessToken(store.getState())).toBeUndefined();
        expect(screen.queryByText('Organization')).not.toBeInTheDocument();
        expect(button('Continue')).toBeDisabled();
    });

    it('cannot continue while signing out', async () => {
        await open();
        act(() => changeAuthStatus('signingOut'));

        expect(button('Signing out…')).toBeDisabled();
        expect(button('Continue')).toBeDisabled();
        expect(screen.getByText('Test User')).toBeInTheDocument();
        expect(screen.queryByText(LOADING)).not.toBeInTheDocument();
        expect(screen.queryByText('Organization')).not.toBeInTheDocument();
    });

    it('sends telemetry for signing in and out', async () => {
        // Each event is sent only once per step, so use a step of its own
        store.dispatch(setFlow(['Telemetry test']));
        setAuthStatus('signedOut');
        signInWithLauncher();
        signOutWithLauncher();
        await open();
        await click(signInButton());
        await click(button('Sign out'));

        expect(
            jest
                .mocked(telemetry.sendEvent)
                .mock.calls.map(([name]) =>
                    name.replace('Step Telemetry test - ', ''),
                ),
        ).toEqual([
            'Authenticate - Signing in',
            'Authenticate - Signed in',
            'Authenticate - Signing out',
            'Authenticate - Signed out',
        ]);
    });

    it('removes the sign-in error when trying again', async () => {
        setAuthStatus('signedOut');
        auth.startSignIn.mockResolvedValueOnce({
            status: false,
            error: 'Sign-in failed',
        });
        await open();
        await click(signInButton());
        expect(screen.getByText('Sign-in failed')).toBeInTheDocument();

        auth.startSignIn.mockReturnValue(new Promise(() => {}));
        await click(signInButton());

        expect(screen.queryByText('Sign-in failed')).not.toBeInTheDocument();
    });

    it('shows only the data of the next user', async () => {
        signOutWithLauncher();
        signInWithLauncher();
        await open();
        await click(button('Sign out'));

        server.reply('token', { body: { access_token: 'token-b' } });
        server.reply('organizations', { body: { data: [org('b')] } });
        server.reply('projects', { body: { data: [project('b')] } });
        await click(signInButton());

        expect(dropdown('Organization').items).toEqual(['Org b']);
        expect(dropdown('Project').items).toEqual(['Project b']);
        expect(selection()).toEqual(['org-b', 'project-b']);
        expect(
            server.requestsTo('organizations').at(-1)!.headers.authorization,
        ).toBe('Bearer token-b');
    });

    it('ignores a late reply after signing out', async () => {
        signOutWithLauncher();
        const lateReply = deferred<Reply>();
        server.reply('organizations', lateReply.promise, {
            body: { data: [org('b')] },
        });
        await open();
        await click(button('Sign out'));
        lateReply.resolve({ body: { data: [org('a')] } });
        await settle();

        act(() => changeAuthStatus('signedIn'));
        await settle();

        expect(dropdown('Organization').items).toEqual(['Org b']);
    });
});

describe('navigation', () => {
    it('Continue and Back change the sub-step', async () => {
        await open();

        await click(button('Continue'));
        expect(getSubStep(store.getState())).toBe(
            CloudSubStep.DEVICE_REGISTRATION,
        );

        await click(button('Back'));
        expect(getSubStep(store.getState())).toBe(CloudSubStep.AUTHENTICATE);
    });

    it('keeps the selection after leaving and returning', async () => {
        useTwoOrganizations();
        const view = await open();
        await dropdown('Organization').select('Org b');
        await dropdown('Project').select('Project b2');
        view.unmount();
        await open();

        expect(selection()).toEqual(['org-b', 'project-b2']);
        expect(dropdown('Organization').selected).toBe('Org b');
        expect(dropdown('Project')).toMatchObject({
            selected: 'Project b2',
            items: ['Project b1', 'Project b2'],
        });
        expectReady();
    });
});
