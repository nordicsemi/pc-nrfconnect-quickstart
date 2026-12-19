/*
 * Copyright (c) 2026 Nordic Semiconductor ASA
 *
 * SPDX-License-Identifier: LicenseRef-Nordic-4-Clause
 */

import { createStore } from '../../app/store';
import { type Choice, setChoice } from '../device/deviceSlice';
import { allReset } from '../flows/reducers';
import { getAccessToken, resetMemfault, setAccessToken } from './memfaultSlice';

const signedInStore = () => {
    const store = createStore();
    store.dispatch(setAccessToken('token'));
    return store;
};

it('stores the access token', () => {
    expect(getAccessToken(createStore().getState())).toBeUndefined();
    expect(getAccessToken(signedInStore().getState())).toBe('token');
});

it('resetMemfault removes the access token', () => {
    const store = signedInStore();
    store.dispatch(resetMemfault());
    expect(getAccessToken(store.getState())).toBeUndefined();
});

it('choosing other firmware removes the access token', () => {
    const store = signedInStore();
    store.dispatch(setChoice({ name: 'other' } as Choice));
    expect(getAccessToken(store.getState())).toBeUndefined();
});

it('resetting all flows removes the access token', () => {
    const store = signedInStore();
    store.dispatch(allReset());
    expect(getAccessToken(store.getState())).toBeUndefined();
});
