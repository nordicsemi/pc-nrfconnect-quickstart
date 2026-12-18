/*
 * Copyright (c) 2026 Nordic Semiconductor ASA
 *
 * SPDX-License-Identifier: LicenseRef-Nordic-4-Clause
 */

import { type AppThunk } from '../../../../app/store';
import { getFinishedCrash } from '../../../memfault/helpers';
import { fetchCrashReport } from '../../../memfault/memfaultApi';
import { type CrashReport } from '../../../memfault/types';

const POLL_INTERVAL_MS = 5000;

const delay = (ms: number, signal: AbortSignal) =>
    new Promise<void>((resolve, reject) => {
        const onAbort = () => {
            clearTimeout(timer);
            reject(new DOMException('Aborted', 'AbortError'));
        };
        const timer = setTimeout(() => {
            signal.removeEventListener('abort', onAbort);
            resolve();
        }, ms);
        signal.addEventListener('abort', onAbort, { once: true });
    });

// The crash that exists now (if any) is old; its date is the baseline for new crashes.
export const fetchCrashBaseline =
    (
        deviceSerial: string,
        signal: AbortSignal,
    ): AppThunk<Promise<string | null>> =>
    async dispatch => {
        const report = await dispatch(fetchCrashReport(deviceSerial, signal));
        const crash = getFinishedCrash(report);
        return crash ? crash.capturedDate : null;
    };

export const pollForNewCrash =
    (
        deviceSerial: string,
        baseline: string | null,
        signal: AbortSignal,
    ): AppThunk<Promise<CrashReport>> =>
    async dispatch => {
        const report = await dispatch(fetchCrashReport(deviceSerial, signal));
        const crash = getFinishedCrash(report);

        if (crash) {
            const isNew =
                baseline === null ||
                Date.parse(crash.capturedDate) > Date.parse(baseline);
            if (isNew) {
                return crash;
            }
        }

        await delay(POLL_INTERVAL_MS, signal);
        return dispatch(pollForNewCrash(deviceSerial, baseline, signal));
    };
