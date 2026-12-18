/*
 * Copyright (c) 2026 Nordic Semiconductor ASA
 *
 * SPDX-License-Identifier: LicenseRef-Nordic-4-Clause
 */

import React, { useEffect } from 'react';
import { describeError } from '@nordicsemiconductor/pc-nrfconnect-shared';

import { useAppDispatch, useAppSelector } from '../../../../../app/store';
import { useGetCrashReportQuery } from '../../../../memfault/crashReportApi';
import { getFinishedCrash, isNewerCrash } from '../../../../memfault/helpers';
import {
    getCrashReportBaselineDate,
    setCrashReport,
    setCrashReportBaselineDate,
} from '../cloudEvaluateSlice';
import Loading from '../Loading';
import { reportEvaluateError } from '../reportError';

const POLL_INTERVAL_MS = 5000;

/* Polls as long as it is mounted, so remove it after a crash or an error */
export default ({
    deviceSerial,
    onError,
}: {
    deviceSerial: string;
    onError: (message: string) => void;
}) => {
    const dispatch = useAppDispatch();
    const baseline = useAppSelector(getCrashReportBaselineDate);

    const {
        currentData: report,
        error,
        refetch,
    } = useGetCrashReportQuery(deviceSerial, {
        pollingInterval: POLL_INTERVAL_MS,
    });

    const isPreparing = baseline === undefined;

    useEffect(() => {
        if (!report) return;
        const crash = getFinishedCrash(report);

        if (baseline === undefined) {
            // The crash that exists now (if any) is old
            dispatch(setCrashReportBaselineDate(crash?.capturedDate ?? null));
            refetch();
        } else if (crash && isNewerCrash(crash, baseline)) {
            dispatch(setCrashReport(crash));
        }
    }, [dispatch, report, baseline, refetch]);

    useEffect(() => {
        if (!error) return;

        reportEvaluateError(
            'Test crash',
            error,
            isPreparing ? 'fetch-baseline' : 'poll-crash',
        );
        onError(describeError(error));
    }, [error, isPreparing, onError]);

    return (
        <Loading
            label={
                isPreparing
                    ? 'Synchronising with the cloud...'
                    : 'Waiting for a crash report from the device. It may take a few moments…'
            }
        />
    );
};
