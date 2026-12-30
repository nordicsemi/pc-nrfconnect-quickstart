/*
 * Copyright (c) 2023 Nordic Semiconductor ASA
 *
 * SPDX-License-Identifier: LicenseRef-Nordic-4-Clause
 */

import React, { useEffect, useLayoutEffect } from 'react';
import { logger, telemetry } from '@nordicsemiconductor/pc-nrfconnect-shared';

import { useAppDispatch, useAppSelector } from '../../app/store';
import { allReset } from '../../common/steps/stepReducers';
import { getSelectedDevice } from '../device/deviceSlice';
import type { Flow } from '../flows';
import getDeviceFlow from '../flows/getDeviceFlow';
import { allReset as flowsAllReset } from '../flows/reducers';
import Connect from './connect';
import Finish from './finish';
import FlowProgress from './FlowProgress';
import {
    getCurrentStepIndex,
    getFlow,
    isConnectVisible,
    setFlow,
} from './flowSlice';
import telemetryThunk from './telemetryThunk';

const useLogSteps = () => {
    const dispatch = useAppDispatch();
    const currentStepIndex = useAppSelector(getCurrentStepIndex);
    const flow = useAppSelector(getFlow);

    // Telemetry when user changes step
    // We use useLayoutEffect here to ensure that the telemetryThunk is sent before any telemetry from sub-steps.
    useLayoutEffect(() => {
        const step = flow[currentStepIndex] || 'Connect';

        logger.debug(`Changed step: ${step}`);
        telemetry.sendEvent('Changed step', { step });

        dispatch(telemetryThunk());
    }, [flow, currentStepIndex, dispatch]);
};

const Flow = () => {
    const dispatch = useAppDispatch();
    const device = useAppSelector(getSelectedDevice);
    const deviceFlow = device && getDeviceFlow(device);
    const currentStepIndex = useAppSelector(getCurrentStepIndex);
    const [flowWithFinish, setFlowWithFinish] = React.useState<Flow[]>([]);

    useEffect(() => {
        if (deviceFlow && !flowWithFinish.length) {
            const newFlow = [...deviceFlow, Finish()];

            dispatch(allReset());
            dispatch(flowsAllReset());
            setFlowWithFinish(newFlow);
            dispatch(setFlow(newFlow.map(f => f.name)));
        }
    }, [deviceFlow, flowWithFinish, dispatch]);

    const Step =
        currentStepIndex >= 0
            ? flowWithFinish[currentStepIndex].component
            : undefined;

    return Step ? <Step /> : null;
};

export default () => {
    const showConnect = useAppSelector(isConnectVisible);

    useLogSteps();

    return (
        <>
            <FlowProgress />
            <div className="tw-flex-1">
                {!showConnect ? <Flow /> : <Connect />}
            </div>
        </>
    );
};
