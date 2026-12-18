/*
 * Copyright (c) 2026 Nordic Semiconductor ASA
 *
 * SPDX-License-Identifier: LicenseRef-Nordic-4-Clause
 */

import { createStore } from '../../../../app/store';
import { type Choice, setChoice } from '../../../device/deviceSlice';
import {
    CloudSubStep,
    getCrashReport,
    getCrashReportBaselineDate,
    getDeviceInfo,
    getMemfault,
    getRegistration,
    getSubStep,
    nextSubStep,
    prevSubStep,
    reset,
    resetMemfault,
    setAccessToken,
    setCrashReport,
    setCrashReportBaselineDate,
    setDeviceInfo,
    setDeviceInfoError,
    setDeviceInfoFetching,
    setRegistration,
    setSelectedOrgSlug,
    setSelectedProjectSlug,
    setSubStep,
} from './cloudEvaluateSlice';

const crash = { reason: 'r', title: 't', capturedDate: 'd', frames: [] };

const filledStore = () => {
    const store = createStore();
    store.dispatch(setSubStep(CloudSubStep.DEVICE_REGISTRATION));
    store.dispatch(setDeviceInfo({ serialNumber: 'SN1' }));
    store.dispatch(setCrashReportBaselineDate('2026-12-01'));
    store.dispatch(setCrashReport(crash));
    store.dispatch(setAccessToken('token'));
    store.dispatch(setSelectedOrgSlug('org-a'));
    store.dispatch(setSelectedProjectSlug('project-a'));
    store.dispatch(setRegistration({ status: 'success', key: 'key' }));
    return store;
};

const expectNoSession = (store: ReturnType<typeof createStore>) => {
    const memfault = getMemfault(store.getState());
    expect(memfault.accessToken).toBeUndefined();
    expect(memfault.selectedOrgSlug).toBeUndefined();
    expect(memfault.selectedProjectSlug).toBeUndefined();
    expect(getRegistration(store.getState())).toEqual({ status: 'idle' });
};

describe('sub-steps', () => {
    it('start with establishing the connection', () => {
        expect(getSubStep(createStore().getState())).toBe(
            CloudSubStep.ESTABLISH_CONNECTION,
        );
    });

    it('go forward in order and stop at the last one', () => {
        const store = createStore();
        const visited = [1, 2, 3, 4, 5].map(() => {
            store.dispatch(nextSubStep());
            return getSubStep(store.getState());
        });

        expect(visited).toEqual([
            CloudSubStep.TRY_LBS,
            CloudSubStep.TEST_CRASH,
            CloudSubStep.AUTHENTICATE,
            CloudSubStep.DEVICE_REGISTRATION,
            CloudSubStep.DEVICE_REGISTRATION,
        ]);
    });

    it('go back and stop at the first one', () => {
        const store = createStore();
        store.dispatch(setSubStep(CloudSubStep.TRY_LBS));

        store.dispatch(prevSubStep());
        store.dispatch(prevSubStep());

        expect(getSubStep(store.getState())).toBe(
            CloudSubStep.ESTABLISH_CONNECTION,
        );
    });
});

describe('device info', () => {
    it('replaces the previous state', () => {
        const store = createStore();
        const deviceInfo = () => getDeviceInfo(store.getState());
        expect(deviceInfo()).toEqual({ status: 'idle' });

        store.dispatch(setDeviceInfoFetching());
        expect(deviceInfo()).toEqual({ status: 'loading' });

        store.dispatch(setDeviceInfoError('No reply'));
        expect(deviceInfo()).toEqual({ status: 'error', message: 'No reply' });

        store.dispatch(setDeviceInfo({ serialNumber: 'SN1', swType: 'app' }));
        expect(deviceInfo()).toEqual({
            status: 'success',
            serialNumber: 'SN1',
            swType: 'app',
        });
    });
});

describe('selecting organization and project', () => {
    it.each([
        ['organization', setSelectedOrgSlug('org-b')],
        ['project', setSelectedProjectSlug('project-b')],
    ])('a different %s resets the registration', (_, action) => {
        const store = filledStore();

        store.dispatch(action);

        expect(getRegistration(store.getState())).toEqual({ status: 'idle' });
    });

    it.each([
        ['organization', setSelectedOrgSlug('org-a')],
        ['project', setSelectedProjectSlug('project-a')],
    ])('the same %s keeps the registration', (_, action) => {
        const store = filledStore();

        store.dispatch(action);

        expect(getRegistration(store.getState())).toEqual({
            status: 'success',
            key: 'key',
        });
    });
});

describe('resetting', () => {
    it('resetMemfault clears only session and registration', () => {
        const store = filledStore();

        store.dispatch(resetMemfault());

        expectNoSession(store);
        const state = store.getState();
        expect(getSubStep(state)).toBe(CloudSubStep.DEVICE_REGISTRATION);
        expect(getDeviceInfo(state).serialNumber).toBe('SN1');
        expect(getCrashReportBaselineDate(state)).toBe('2026-12-01');
        expect(getCrashReport(state)).toEqual(crash);
    });

    it.each([
        ['reset', reset()],
        ['choosing other firmware', setChoice({ name: 'other' } as Choice)],
    ])('%s clears everything', (_, action) => {
        const store = filledStore();

        store.dispatch(action);

        expectNoSession(store);
        const state = store.getState();
        expect(getSubStep(state)).toBe(CloudSubStep.ESTABLISH_CONNECTION);
        expect(getDeviceInfo(state)).toEqual({ status: 'idle' });
        expect(getCrashReportBaselineDate(state)).toBeUndefined();
        expect(getCrashReport(state)).toBeUndefined();
    });
});
