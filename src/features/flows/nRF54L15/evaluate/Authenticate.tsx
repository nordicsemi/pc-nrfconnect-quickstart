/*
 * Copyright (c) 2026 Nordic Semiconductor ASA
 *
 * SPDX-License-Identifier: LicenseRef-Nordic-4-Clause
 */

import React, { useEffect, useRef, useState } from 'react';
import {
    Button,
    describeError,
    Dropdown,
    type DropdownItem,
    IssueBox,
    Spinner,
} from '@nordicsemiconductor/pc-nrfconnect-shared';
import {
    type AuthState,
    inMain as auth,
} from '@nordicsemiconductor/pc-nrfconnect-shared/ipc/auth';

import Logomark from '../../../../../resources/Logomark.svg';
import { useAppDispatch, useAppSelector } from '../../../../app/store';
import { Back } from '../../../../common/Back';
import Main from '../../../../common/Main';
import { Next, Skip } from '../../../../common/Next';
import telemetryThunk from '../../../flow/telemetryThunk';
import { toError } from '../../../memfault/helpers';
import {
    endMemfaultSession,
    useGetOrganizationsQuery,
    useGetProjectsQuery,
    useProvisionAccountQuery,
} from '../../../memfault/memfaultApi';
import { type Organization, type Project } from '../../../memfault/types';
import {
    getMemfault,
    nextSubStep,
    prevSubStep,
    setSelectedOrgSlug,
    setSelectedProjectSlug,
} from './cloudEvaluateSlice';
import { reportEvaluateError } from './reportError';

const NO_PROJECTS = 'No projects found for this organization';

const emptyItem: DropdownItem<string> = { label: '', value: '' };

const toDropdownItems = (
    entries: (Organization | Project)[] | undefined,
): DropdownItem<string>[] =>
    (entries ?? []).map(({ name, slug }) => ({ label: name, value: slug }));

// Loads the account, its organizations and the projects of the selected one.
// Each request waits for the one before.
const useMemfaultData = (
    isSignedIn: boolean,
    selectedOrgSlug: string | undefined,
) => {
    const account = useProvisionAccountQuery(undefined, { skip: !isSignedIn });
    const organizations = useGetOrganizationsQuery(undefined, {
        skip: !isSignedIn || !account.isSuccess,
    });
    const projects = useGetProjectsQuery(selectedOrgSlug ?? '', {
        skip: !isSignedIn || !organizations.isSuccess || !selectedOrgSlug,
    });

    const getErrorMessage = () => {
        if (account.isError) {
            const message = 'Failed to obtain your Memfault account';
            return toError(message, account.error).message;
        }
        if (organizations.isError) {
            const message = 'Failed to fetch organizations';
            return toError(message, organizations.error).message;
        }
        if (
            organizations.isSuccess &&
            !organizations.isFetching &&
            !organizations.currentData?.length
        ) {
            return 'No organizations found for this account';
        }
        if (projects.isError) {
            const message = 'Failed to fetch projects';
            return toError(message, projects.error).message;
        }
        // An empty list is no error, so that another organization can be selected
        if (
            projects.isSuccess &&
            !projects.isFetching &&
            !projects.currentData
        ) {
            return NO_PROJECTS;
        }
    };

    const retry = () => {
        if (account.isError) account.refetch();
        else if (organizations.currentData?.length) projects.refetch();
        else organizations.refetch();
    };

    return {
        organizations: organizations.currentData,
        // Not `data`, which would be the projects of the previous organization
        // while those of a newly selected one are loading
        projects: projects.currentData,
        errorMessage: getErrorMessage(),
        retry,
    };
};

export default () => {
    const dispatch = useAppDispatch();
    const { selectedOrgSlug, selectedProjectSlug } =
        useAppSelector(getMemfault);
    const [authState, setAuthState] = useState<AuthState | null>(null);
    const [authError, setAuthError] = useState<string | null>(null);
    const signInStarted = useRef(false);
    const signOutStarted = useRef(false);

    const authStatus = authState?.status;
    const account = authState?.account ?? null;

    const isSignedIn = authStatus === 'signedIn' || authStatus === 'signingOut';
    const isAuthenticating = authStatus === 'signingIn';
    const needsReauth = authStatus === 'interactionRequired';

    const { organizations, projects, errorMessage, retry } = useMemfaultData(
        authStatus === 'signedIn',
        selectedOrgSlug,
    );
    const isOrgSelected = organizations?.some(o => o.slug === selectedOrgSlug);
    const isProjectSelected = projects?.some(
        p => p.slug === selectedProjectSlug,
    );
    const isLoading = authStatus === 'signedIn' && !projects && !errorMessage;

    useEffect(() => {
        auth.getAuthStatus().then(setAuthState);
        auth.registerOnStateChanged(state => {
            if (state.status === 'signingIn') {
                signInStarted.current = true;
                dispatch(telemetryThunk('Authenticate - Signing in'));
            } else if (signInStarted.current && state.status === 'signedIn') {
                signInStarted.current = false;
                dispatch(telemetryThunk('Authenticate - Signed in'));
            } else if (signInStarted.current && state.status === 'signedOut') {
                signInStarted.current = false;
                dispatch(telemetryThunk('Authenticate - Sign-in cancelled'));
            }

            if (state.status === 'signingOut') {
                signOutStarted.current = true;
                dispatch(telemetryThunk('Authenticate - Signing out'));
            } else if (signOutStarted.current && state.status === 'signedOut') {
                signOutStarted.current = false;
                dispatch(telemetryThunk('Authenticate - Signed out'));
            }

            setAuthState(state);
        });
    }, [dispatch]);

    const signIn = async () => {
        setAuthError(null);
        // Before signing in, because the requests start as soon as it is done
        dispatch(endMemfaultSession());
        try {
            const signInResult = await auth.startSignIn();
            if (!signInResult.status) {
                reportEvaluateError(
                    'Authenticate',
                    signInResult.error,
                    'sign-in',
                );
                setAuthError(signInResult.error);
            }
        } catch (e) {
            reportEvaluateError('Authenticate', e, 'sign-in');
            setAuthError(describeError(e));
        }
    };

    const signOut = async () => {
        await auth.singleSignOut();
        dispatch(endMemfaultSession());
    };

    useEffect(() => {
        if (errorMessage) {
            reportEvaluateError(
                'Authenticate',
                new Error(errorMessage),
                'connect',
            );
        }
    }, [errorMessage]);

    // Select the first entry, if nothing which exists is selected
    useEffect(() => {
        if (organizations?.length && !isOrgSelected) {
            dispatch(setSelectedOrgSlug(organizations[0].slug));
        }
    }, [dispatch, organizations, isOrgSelected]);

    useEffect(() => {
        if (projects?.length && !isProjectSelected) {
            dispatch(setSelectedProjectSlug(projects[0].slug));
        }
    }, [dispatch, projects, isProjectSelected]);

    const orgItems = toDropdownItems(organizations);
    const projectItems = toDropdownItems(projects);
    const selectedOrgItem =
        orgItems.find(i => i.value === selectedOrgSlug) ?? emptyItem;
    const selectedProjectItem =
        projectItems.find(i => i.value === selectedProjectSlug) ?? emptyItem;

    const signInPrompt = needsReauth
        ? 'Your session has expired. Sign in again.'
        : 'Sign in to continue.';

    return (
        <Main className="tw-min-h-0 tw-flex-1">
            <Main.Content
                heading="Register your device"
                fillHeight
                noScrollBar={!!organizations && !errorMessage}
            >
                <div className="tw-flex tw-flex-col tw-gap-5">
                    <div className="tw-flex tw-flex-col tw-gap-2">
                        <p>
                            Connect your device to the cloud to capture crashes,
                            push OTA updates, and debug remotely.
                        </p>
                        <ol className="tw-list-inside tw-list-disc">
                            <li>Over-the-air firmware updates</li>
                            <li>Remote crash analysis and debugging</li>
                            <li>
                                Access to DevZone, technical documentation, and
                                learning resources
                            </li>
                        </ol>
                    </div>
                    {isSignedIn ? (
                        <div className="tw-flex tw-flex-col tw-gap-5 tw-border-t tw-border-gray-200 tw-pt-5">
                            <div className="tw-flex tw-flex-row tw-justify-between">
                                <p className="tw-leading-none">
                                    Signed in as{' '}
                                    <b>{account?.name ?? account?.username}</b>
                                </p>
                                <Button
                                    variant="link-button"
                                    size="sm"
                                    onClick={signOut}
                                    disabled={authStatus === 'signingOut'}
                                >
                                    {authStatus === 'signingOut'
                                        ? 'Signing out…'
                                        : 'Sign out'}
                                </Button>
                            </div>

                            {isLoading && (
                                <div className="tw-flex tw-flex-row tw-items-center tw-gap-2">
                                    <Spinner size="sm" />
                                    <span className="tw-text-xs">
                                        Loading organizations and projects…
                                    </span>
                                </div>
                            )}

                            {organizations && !errorMessage && (
                                <div className="tw-flex tw-flex-row tw-gap-2">
                                    <Dropdown
                                        label="Organization"
                                        items={orgItems}
                                        onSelect={item =>
                                            dispatch(
                                                setSelectedOrgSlug(item.value),
                                            )
                                        }
                                        numItemsBeforeScroll={4}
                                        selectedItem={selectedOrgItem}
                                        size="sm"
                                    />
                                    <Dropdown
                                        label="Project"
                                        items={projectItems}
                                        onSelect={item =>
                                            dispatch(
                                                setSelectedProjectSlug(
                                                    item.value,
                                                ),
                                            )
                                        }
                                        numItemsBeforeScroll={4}
                                        selectedItem={selectedProjectItem}
                                        size="sm"
                                    />
                                </div>
                            )}

                            {projects?.length === 0 && (
                                <p className="tw-text-xs">{NO_PROJECTS}</p>
                            )}

                            {errorMessage && (
                                <IssueBox
                                    mdiIcon="mdi-lightbulb-alert-outline"
                                    color="tw-text-red"
                                    title={errorMessage}
                                />
                            )}
                        </div>
                    ) : (
                        <>
                            <p className={needsReauth ? 'tw-text-red' : ''}>
                                {signInPrompt}
                            </p>
                            <div className="tw-flex tw-flex-col tw-gap-6">
                                <div className="tw-flex tw-flex-row tw-gap-2.5">
                                    <Button
                                        variant="link-button"
                                        size="xl"
                                        onClick={signIn}
                                        className="tw-w-fit"
                                        disabled={isAuthenticating}
                                    >
                                        <div className="tw-flex tw-flex-row tw-items-center tw-justify-center tw-gap-2">
                                            <img
                                                src={Logomark}
                                                alt="myNordic logo"
                                                className="tw-h-[17px] tw-w-[20px]"
                                            />
                                            <span>
                                                Sign in with myNordic to
                                                register your device
                                            </span>
                                            {isAuthenticating && (
                                                <Spinner size="sm" />
                                            )}
                                        </div>
                                    </Button>
                                    {isAuthenticating && (
                                        <Button
                                            variant="secondary"
                                            size="lg"
                                            onClick={() => auth.cancelSignIn()}
                                        >
                                            Cancel
                                        </Button>
                                    )}
                                </div>
                                {authError && (
                                    <IssueBox
                                        mdiIcon="mdi-lightbulb-alert-outline"
                                        color="tw-text-red"
                                        title={authError}
                                    />
                                )}
                            </div>
                        </>
                    )}
                </div>
            </Main.Content>
            <Main.Footer>
                <Back onClick={() => dispatch(prevSubStep())} />
                {errorMessage ? (
                    <>
                        <Skip onClick={() => dispatch(nextSubStep())} />
                        <Next label="Retry" onClick={retry} />
                    </>
                ) : (
                    <Next
                        disabled={!isProjectSelected}
                        onClick={() => dispatch(nextSubStep())}
                    />
                )}
            </Main.Footer>
        </Main>
    );
};
