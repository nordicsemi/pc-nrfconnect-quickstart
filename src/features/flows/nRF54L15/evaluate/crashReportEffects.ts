/*
 * Copyright (c) 2026 Nordic Semiconductor ASA
 *
 * SPDX-License-Identifier: LicenseRef-Nordic-4-Clause
 */

import { type AppThunk } from '../../../../app/store';
import {
    getFinishedCrash,
    memfaultApi,
    resultOf,
    untracked,
} from './memfaultApi';
import { type CrashReport } from './types';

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

const fetchFinishedCrash =
    (
        deviceSerial: string,
        signal: AbortSignal,
    ): AppThunk<Promise<CrashReport | null>> =>
    async dispatch => {
        if (signal.aborted) {
            throw new DOMException('Aborted', 'AbortError');
        }

        const request = dispatch(
            memfaultApi.endpoints.getCrashReport.initiate(
                deviceSerial,
                untracked,
            ),
        );
        const onAbort = () => request.abort();
        signal.addEventListener('abort', onAbort, { once: true });
        try {
            return getFinishedCrash(await resultOf(request));
        } finally {
            signal.removeEventListener('abort', onAbort);
        }
    };

// The crash that exists now (if any) is old; its date is the baseline for new crashes.
export const fetchCrashBaseline =
    (
        deviceSerial: string,
        signal: AbortSignal,
    ): AppThunk<Promise<string | null>> =>
    async dispatch => {
        const crash = await dispatch(fetchFinishedCrash(deviceSerial, signal));
        return crash ? crash.capturedDate : null;
    };

export const pollForNewCrash =
    (
        deviceSerial: string,
        baseline: string | null,
        signal: AbortSignal,
    ): AppThunk<Promise<CrashReport>> =>
    async dispatch => {
        const crash = await dispatch(fetchFinishedCrash(deviceSerial, signal));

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
