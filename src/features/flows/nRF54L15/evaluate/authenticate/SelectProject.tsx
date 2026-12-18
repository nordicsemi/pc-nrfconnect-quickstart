/*
 * Copyright (c) 2026 Nordic Semiconductor ASA
 *
 * SPDX-License-Identifier: LicenseRef-Nordic-4-Clause
 */

import React, { type ReactNode } from 'react';
import { skipToken } from '@reduxjs/toolkit/query/react';

import { useAppSelector } from '../../../../../app/store';
import { useGetProjectsQuery } from '../../../../memfault/memfaultApi';
import { type Organization } from '../../../../memfault/types';
import {
    getMemfault,
    setSelectedOrgSlug,
    setSelectedProjectSlug,
} from '../cloudEvaluateSlice';
import Loading from '../Loading';
import SubStepFooter from '../SubStepFooter';
import AuthenticateLayout from './AuthenticateLayout';
import LoadError from './LoadError';
import SlugDropdown from './SlugDropdown';

const NO_PROJECTS = 'No projects found for this organization';

export default ({
    account,
    organizations,
}: {
    account: ReactNode;
    organizations: Organization[];
}) => {
    const { selectedOrgSlug, selectedProjectSlug } =
        useAppSelector(getMemfault);
    const {
        // Not `data`, which would be the projects of the previous organization
        // while those of a newly selected one are loading
        currentData: projects,
        error,
        isError,
        isFetching,
        isSuccess,
        refetch,
    } = useGetProjectsQuery(selectedOrgSlug ?? skipToken);

    // An empty list is no error, so that another organization can be selected
    const isListMissing = isSuccess && !isFetching && !projects;

    if (isError || isListMissing) {
        return (
            <LoadError
                account={account}
                message={isError ? error.message : NO_PROJECTS}
                onRetry={refetch}
            />
        );
    }

    const isProjectSelected = projects?.some(
        ({ slug }) => slug === selectedProjectSlug,
    );

    return (
        <AuthenticateLayout
            account={account}
            footer={<SubStepFooter disabled={!isProjectSelected} />}
            noScrollBar
        >
            {!projects && (
                <Loading label="Loading organizations and projects…" />
            )}
            <div className="tw-flex tw-flex-row tw-gap-2">
                <SlugDropdown
                    label="Organization"
                    entries={organizations}
                    selectedSlug={selectedOrgSlug}
                    select={setSelectedOrgSlug}
                />
                <SlugDropdown
                    label="Project"
                    entries={projects}
                    selectedSlug={selectedProjectSlug}
                    select={setSelectedProjectSlug}
                />
            </div>
            {projects?.length === 0 && (
                <p className="tw-text-xs">{NO_PROJECTS}</p>
            )}
        </AuthenticateLayout>
    );
};
