/*
 * Copyright (c) 2026 Nordic Semiconductor ASA
 *
 * SPDX-License-Identifier: LicenseRef-Nordic-4-Clause
 */

import React, { useEffect, useState } from 'react';
import { IssueBox, NoticeBox } from '@nordicsemiconductor/pc-nrfconnect-shared';

import { useAppDispatch, useAppSelector } from '../../../../app/store';
import Main from '../../../../common/Main';
import {
    getCrashReport,
    getCrashReportBaselineDate,
    getDeviceInfo,
} from './cloudEvaluateSlice';
import { fetchDeviceInfo } from './deviceInfoEffects';
import Loading from './Loading';
import SubStepFooter from './SubStepFooter';
import CrashDetails from './testCrash/CrashDetails';
import WaitForCrash from './testCrash/WaitForCrash';

const TIMEOUT_MS = 60000;

export default ({ vComIndex }: { vComIndex: number }) => {
    const dispatch = useAppDispatch();
    const deviceInfo = useAppSelector(getDeviceInfo);
    const crashReportBaselineDate = useAppSelector(getCrashReportBaselineDate);
    const crashReport = useAppSelector(getCrashReport);
    const [error, setError] = useState<string>();
    const [takingTooLong, setTakingTooLong] = useState(false);

    const isUnfinished = !crashReport && !error;

    useEffect(() => {
        if (!isUnfinished) return undefined;

        const timer = setTimeout(() => setTakingTooLong(true), TIMEOUT_MS);
        return () => clearTimeout(timer);
    }, [isUnfinished]);

    const serialNumber =
        deviceInfo.status === 'success' ? deviceInfo.serialNumber : undefined;

    const preparingBaseline =
        deviceInfo.status === 'success' &&
        crashReportBaselineDate === undefined &&
        isUnfinished;

    const getRetry = () => {
        if (error) return () => setError(undefined);
        if (deviceInfo.status === 'error') {
            return () => dispatch(fetchDeviceInfo(vComIndex));
        }
    };
    const retry = getRetry();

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
                        <Loading label="Reading device information…" />
                    )}

                    {serialNumber && isUnfinished && (
                        <WaitForCrash
                            deviceSerial={serialNumber}
                            onError={setError}
                        />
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

                    {crashReport && <CrashDetails crashReport={crashReport} />}
                </div>
            </Main.Content>
            <SubStepFooter
                disabled={!crashReport}
                onRetry={retry}
                showSkip={(!!retry || takingTooLong) && !crashReport}
            />
        </Main>
    );
};
