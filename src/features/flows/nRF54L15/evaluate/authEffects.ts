/*
 * Copyright (c) 2026 Nordic Semiconductor ASA
 *
 * SPDX-License-Identifier: LicenseRef-Nordic-4-Clause
 */

import describeError from '@nordicsemiconductor/pc-nrfconnect-shared/src/logging/describeError';

import { type AppThunk } from '../../../../app/store';
import {
    fetchOrganizations,
    fetchProjects,
    provisionAccount,
} from '../../../memfault/memfaultApi';
import {
    setMemfaultError,
    setMemfaultLoading,
    setMemfaultSuccess,
    setProjects,
} from './cloudEvaluateSlice';
import { reportEvaluateError } from './reportError';

export const connectMemfault =
    (): AppThunk<Promise<void>> => async dispatch => {
        dispatch(setMemfaultLoading());
        try {
            await dispatch(provisionAccount());

            const organizations = await dispatch(fetchOrganizations());
            if (organizations.length === 0) {
                throw new Error('No organizations found for this account');
            }
            const projects = await dispatch(
                fetchProjects(organizations[0].slug),
            );
            dispatch(setMemfaultSuccess({ organizations, projects }));
        } catch (e) {
            reportEvaluateError('Authenticate', e, 'connect');
            dispatch(setMemfaultError(describeError(e)));
        }
    };

export const fetchProjectsForOrg =
    (orgSlug: string): AppThunk<Promise<void>> =>
    async dispatch => {
        try {
            const projects = await dispatch(fetchProjects(orgSlug));
            dispatch(setProjects({ projects }));
        } catch (e) {
            reportEvaluateError('Authenticate', e, 'select-org');
            dispatch(setMemfaultError(describeError(e)));
        }
    };
