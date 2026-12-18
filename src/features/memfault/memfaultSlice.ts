/*
 * Copyright (c) 2026 Nordic Semiconductor ASA
 *
 * SPDX-License-Identifier: LicenseRef-Nordic-4-Clause
 */

import { createSlice, type PayloadAction } from '@reduxjs/toolkit';

import { type RootState } from '../../app/store';
import { setChoice } from '../device/deviceSlice';

interface State {
    accessToken: string | undefined;
}

const initialState: State = {
    accessToken: undefined,
};

const slice = createSlice({
    name: 'memfault',
    initialState,
    reducers: {
        setAccessToken: (state, { payload }: PayloadAction<string>) => {
            state.accessToken = payload;
        },
        // Dispatch `endMemfaultSession` instead, which also clears the cache.
        // Flows which store data of the session should also handle this action
        // in their own slice.
        resetMemfault: () => initialState,
    },
    extraReducers: builder => {
        // Resets when device or FW are changed.
        builder.addCase(setChoice, () => initialState);
    },
});

export const { setAccessToken, resetMemfault } = slice.actions;

export const getAccessToken = (state: RootState) => state.memfault.accessToken;

export default slice.reducer;
