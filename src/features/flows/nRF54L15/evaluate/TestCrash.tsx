/*
 * Copyright (c) 2026 Nordic Semiconductor ASA
 *
 * SPDX-License-Identifier: LicenseRef-Nordic-4-Clause
 */

import React, { useEffect, useState } from 'react';
import {
    IssueBox,
    NoticeBox,
    Spinner,
    useStopwatch,
} from '@nordicsemiconductor/pc-nrfconnect-shared';
import describeError from '@nordicsemiconductor/pc-nrfconnect-shared/src/logging/describeError';

import { useAppDispatch, useAppSelector } from '../../../../app/store';
import { Back } from '../../../../common/Back';
import Main from '../../../../common/Main';
import { Next, Skip } from '../../../../common/Next';
import {
    getCrashReport,
    getCrashReportBaselineDate,
    getDeviceInfo,
    nextSubStep,
    prevSubStep,
    setCrashReport,
    setCrashReportBaselineDate,
} from './cloudEvaluateSlice';
import { fetchCrashBaseline, pollForNewCrash } from './crashReportEffects';
import { fetchDeviceInfo } from './deviceInfoEffects';
import { reportEvaluateError } from './reportError';

const TIMEOUT_MS = 60000;

export default ({ vComIndex }: { vComIndex: number }) => {
    const dispatch = useAppDispatch();
    const deviceInfo = useAppSelector(getDeviceInfo);
    const crashReportBaselineDate = useAppSelector(getCrashReportBaselineDate);
    const crashReport = useAppSelector(getCrashReport);
    const [error, setError] = useState<string>();

    const { reset, pause, start, time } = useStopwatch({
        autoStart: !crashReport,
        resolution: TIMEOUT_MS,
    });

    const [takingTooLong, setTakingTooLong] = useState(false);

    useEffect(() => {
        if (time >= TIMEOUT_MS) {
            setTakingTooLong(true);
        }
    }, [time]);

    const serialNumber =
        deviceInfo.status === 'success' ? deviceInfo.serialNumber : undefined;

    useEffect(() => {
        if (!serialNumber || crashReport || error) {
            return undefined;
        }

        const controller = new AbortController();

        if (crashReportBaselineDate === undefined) {
            // First establish the baseline: whatever crash exists now is old.
            dispatch(fetchCrashBaseline(serialNumber, controller.signal))
                .then(b => dispatch(setCrashReportBaselineDate(b)))
                .catch(e => {
                    pause();
                    if ((e as Error).name === 'AbortError') {
                        return;
                    }
                    reportEvaluateError('Test crash', e, 'fetch-baseline');
                    setError(describeError(e));
                });
        } else {
            dispatch(
                pollForNewCrash(
                    serialNumber,
                    crashReportBaselineDate,
                    controller.signal,
                ),
            )
                .then(crash => {
                    dispatch(setCrashReport(crash));
                })
                .catch(e => {
                    if ((e as Error).name === 'AbortError') {
                        return;
                    }
                    reportEvaluateError('Test crash', e, 'poll-crash');
                    setError(describeError(e));
                })
                .finally(() => {
                    pause();
                });
        }

        return () => {
            console.log('TestCrash: aborting fetch/poll for crash report');
            controller.abort();
        };
        // Once the baseline is established the effect re-runs and starts polling for a new crash.
    }, [
        dispatch,
        serialNumber,
        crashReport,
        error,
        crashReportBaselineDate,
        reset,
        pause,
    ]);

    useEffect(() => {
        if (!error) {
            start(0);
        }
    }, [error, start]);

    const preparingBaseline =
        deviceInfo.status === 'success' &&
        crashReportBaselineDate === undefined &&
        !crashReport &&
        !error;

    const waitingForCrash =
        deviceInfo.status === 'success' &&
        crashReportBaselineDate !== undefined &&
        !crashReport &&
        !error;

    return (
        <Main>
            <Main.Content
                heading="Remote connection"
                subHeading="Trigger a test crash"
                fillHeight
            >
                <div className="tw-flex tw-flex-col tw-gap-4">
                    {!preparingBaseline && (
                        <div className="tw-flex tw-flex-col tw-gap-1">
                            <span>
                                Trigger a test crash by pressing <b>Button 1</b>
                                .
                            </span>
                            <span>
                                Your device will fault, reboot, and disconnect
                                from the app. You need to reconnect the device
                                to the app, which will send the crash report to
                                the cloud over Bluetooth LE.
                            </span>
                        </div>
                    )}

                    {deviceInfo.status === 'loading' && (
                        <div className="tw-flex tw-flex-row tw-items-center tw-gap-3">
                            <Spinner size="sm" />
                            <span className="tw-text-xs">
                                Reading device information…
                            </span>
                        </div>
                    )}

                    {preparingBaseline && (
                        <div className="tw-flex tw-flex-row tw-items-center tw-gap-3">
                            <Spinner size="sm" />
                            <span className="tw-text-xs">
                                Synchronising with the cloud...
                            </span>
                        </div>
                    )}

                    {waitingForCrash && (
                        <div className="tw-flex tw-flex-row tw-items-center tw-gap-3">
                            <Spinner size="sm" />
                            <span className="tw-text-xs">
                                Waiting for a crash report from the device. It
                                may take a few moments…
                            </span>
                        </div>
                    )}

                    {!crashReport && takingTooLong && (
                        <NoticeBox
                            mdiIcon="mdi-information-outline"
                            color="tw-text-primary"
                            title="This is taking longer than expected."
                            content={
                                <div className="tw-flex tw-flex-col tw-gap-1">
                                    <span>
                                        This is taking longer than expected...
                                        <br />
                                        Be sure to press <b>Button 1</b> and
                                        reconnect to the mobile app.
                                        Alternatively you can skip this step.
                                    </span>
                                </div>
                            }
                        />
                    )}

                    {deviceInfo.status === 'error' && (
                        <IssueBox
                            mdiIcon="mdi-lightbulb-alert-outline"
                            color="tw-text-red"
                            title={
                                deviceInfo.message ??
                                'Failed to read device information'
                            }
                        />
                    )}

                    {error && (
                        <IssueBox
                            mdiIcon="mdi-lightbulb-alert-outline"
                            color="tw-text-red"
                            title={error}
                        />
                    )}

                    {crashReport && (
                        <div className="tw-flex tw-flex-col tw-gap-2">
                            <div className="tw-text-green-500">
                                Information about your crash reached the cloud.
                            </div>
                            <div className="tw-flex tw-flex-col tw-border tw-border-gray-200">
                                <div className="tw-border-b tw-border-gray-200 tw-bg-gray-50 tw-p-2">
                                    <b>{crashReport.reason}</b> —{' '}
                                    {crashReport.title}
                                </div>
                                <div className="tw-p-2 tw-ps-5">
                                    <ul className="tw-flex tw-flex-col tw-gap-1 tw-text-sm">
                                        {crashReport.frames.map(f => (
                                            <li
                                                key={f.index}
                                                className="tw-text-xs"
                                            >
                                                #{f.index}&emsp;{f.function} (
                                                {f.file}:{f.lineno})
                                            </li>
                                        ))}
                                    </ul>
                                </div>
                                <div className="tw-border-t tw-border-gray-200 tw-p-2 tw-text-xs tw-text-gray-500">
                                    Captured at:{' '}
                                    {new Date(
                                        crashReport.capturedDate,
                                    ).toLocaleString('en-US')}
                                </div>
                            </div>
                        </div>
                    )}
                </div>
            </Main.Content>
            <Main.Footer>
                <Back onClick={() => dispatch(prevSubStep())} />
                {(error || deviceInfo.status === 'error' || takingTooLong) &&
                    !crashReport && (
                        <Skip
                            label="Skip"
                            onClick={() => dispatch(nextSubStep())}
                        />
                    )}

                {error || deviceInfo.status === 'error' ? (
                    <Next
                        label="Retry"
                        onClick={() => {
                            if (error) {
                                setError(undefined);
                            } else {
                                dispatch(fetchDeviceInfo(vComIndex));
                            }
                        }}
                    />
                ) : (
                    <Next
                        disabled={!crashReport || !!error}
                        onClick={() => dispatch(nextSubStep())}
                    />
                )}
            </Main.Footer>
        </Main>
    );
};
