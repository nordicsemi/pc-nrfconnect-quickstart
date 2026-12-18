/*
 * Copyright (c) 2026 Nordic Semiconductor ASA
 *
 * SPDX-License-Identifier: LicenseRef-Nordic-4-Clause
 */

import { createSlice, type PayloadAction } from '@reduxjs/toolkit';

import { type RootState } from '../../../../app/store';
import { setChoice } from '../../../device/deviceSlice';
import { resetMemfault } from '../../../memfault/memfaultSlice';
import { type CrashReport } from '../../../memfault/types';
import { type AsyncStatus } from './types';

export enum CloudSubStep {
    ESTABLISH_CONNECTION,
    TRY_LBS,
    TEST_CRASH,
    AUTHENTICATE,
    DEVICE_REGISTRATION,
}

const LAST_SUB_STEP = CloudSubStep.DEVICE_REGISTRATION;

export const cloudSubStepTelemetryName = (subStep: CloudSubStep) => {
    switch (subStep) {
        case CloudSubStep.ESTABLISH_CONNECTION:
            return 'Remote connection - Use your phone as a gateway';
        case CloudSubStep.TRY_LBS:
            return 'Remote connection - Try the LED Button Service';
        case CloudSubStep.TEST_CRASH:
            return 'Remote connection - Trigger a test crash';
        case CloudSubStep.AUTHENTICATE:
            return 'Register your device - Authenticate';
        case CloudSubStep.DEVICE_REGISTRATION:
            return 'Register your device - Device registration';
    }
};

interface DeviceInfoState {
    status: AsyncStatus;
    serialNumber?: string;
    swType?: string;
    swVersion?: string;
    hwVersion?: string;
    message?: string;
}

export type RegistrationStage =
    | 'assign-project-key'
    | 'reset-device'
    | 'register-device';

interface RegistrationState {
    status: AsyncStatus;
    stage?: RegistrationStage;
    message?: string;
    key?: string;
}

interface MemfaultState {
    selectedOrgSlug: string | undefined;
    selectedProjectSlug: string | undefined;
}

const initialMemfault: MemfaultState = {
    selectedOrgSlug: undefined,
    selectedProjectSlug: undefined,
};

interface State {
    subStep: CloudSubStep;
    deviceInfo: DeviceInfoState;
    crashReportBaselineDate?: string | null;
    crashReport?: CrashReport;
    registration: RegistrationState;
    memfault: MemfaultState;
}

const initialState: State = {
    subStep: CloudSubStep.ESTABLISH_CONNECTION,
    deviceInfo: { status: 'idle' },
    registration: { status: 'idle' },
    memfault: initialMemfault,
};

const slice = createSlice({
    name: 'nrf54l15Cloud',
    initialState,
    reducers: {
        setSubStep: (state, { payload }: PayloadAction<CloudSubStep>) => {
            state.subStep = payload;
        },
        nextSubStep: state => {
            state.subStep = Math.min(state.subStep + 1, LAST_SUB_STEP);
        },
        prevSubStep: state => {
            state.subStep = Math.max(
                state.subStep - 1,
                CloudSubStep.ESTABLISH_CONNECTION,
            );
        },
        setDeviceInfoFetching: state => {
            state.deviceInfo = { status: 'loading' };
        },
        setDeviceInfo: (
            state,
            {
                payload,
            }: PayloadAction<Omit<DeviceInfoState, 'status' | 'message'>>,
        ) => {
            state.deviceInfo = { status: 'success', ...payload };
        },
        setDeviceInfoError: (state, { payload }: PayloadAction<string>) => {
            state.deviceInfo = { status: 'error', message: payload };
        },
        setCrashReportBaselineDate: (
            state,
            { payload }: PayloadAction<string | null>,
        ) => {
            state.crashReportBaselineDate = payload;
        },
        setCrashReport: (state, { payload }: PayloadAction<CrashReport>) => {
            state.crashReport = payload;
        },
        setRegistration: (
            state,
            { payload }: PayloadAction<RegistrationState>,
        ) => {
            state.registration = payload;
        },
        setSelectedOrgSlug: (state, { payload }: PayloadAction<string>) => {
            if (state.memfault.selectedOrgSlug !== payload) {
                state.registration = { status: 'idle' };
            }
            state.memfault.selectedOrgSlug = payload;
        },
        setSelectedProjectSlug: (state, { payload }: PayloadAction<string>) => {
            if (state.memfault.selectedProjectSlug !== payload) {
                state.registration = { status: 'idle' };
            }
            state.memfault.selectedProjectSlug = payload;
        },
        reset: () => initialState,
    },
    extraReducers: builder => {
        // Resets when device or FW are changed.
        builder.addCase(setChoice, () => initialState);
        builder.addCase(resetMemfault, state => {
            state.memfault = initialMemfault;
            state.registration = { status: 'idle' };
        });
    },
});

export const {
    setSubStep,
    nextSubStep,
    prevSubStep,
    setDeviceInfoFetching,
    setDeviceInfo,
    setDeviceInfoError,
    setCrashReportBaselineDate,
    setCrashReport,
    setRegistration,
    setSelectedOrgSlug,
    setSelectedProjectSlug,
    reset,
} = slice.actions;

export const getSubStep = (state: RootState) =>
    state.flows.nrf54l15Cloud.subStep;
export const getDeviceInfo = (state: RootState) =>
    state.flows.nrf54l15Cloud.deviceInfo;
export const getCrashReportBaselineDate = (state: RootState) =>
    state.flows.nrf54l15Cloud.crashReportBaselineDate;
export const getCrashReport = (state: RootState) =>
    state.flows.nrf54l15Cloud.crashReport;
export const getRegistration = (state: RootState) =>
    state.flows.nrf54l15Cloud.registration;
export const getMemfault = (state: RootState) =>
    state.flows.nrf54l15Cloud.memfault;

export default slice.reducer;
