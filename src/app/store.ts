/*
 * Copyright (c) 2023 Nordic Semiconductor ASA
 *
 * SPDX-License-Identifier: LicenseRef-Nordic-4-Clause
 */

import {
    type TypedUseSelectorHook,
    useDispatch,
    useSelector,
} from 'react-redux';
import {
    type AnyAction,
    configureStore,
    type ThunkAction,
} from '@reduxjs/toolkit';

import steps from '../common/steps/stepReducers';
import device from '../features/device/deviceSlice';
import flowProgress from '../features/flow/flowSlice';
import flows from '../features/flows/reducers';
import { crashReportApi } from '../features/memfault/crashReportApi';
import { memfaultApi } from '../features/memfault/memfaultApi';
import memfault from '../features/memfault/memfaultSlice';

const ifBuiltForDevelopment = <X>(value: X) =>
    process.env.NODE_ENV === 'development' ? value : undefined;

export const createStore = () =>
    configureStore({
        reducer: {
            device,
            flowProgress,
            steps,
            flows,
            memfault,
            [memfaultApi.reducerPath]: memfaultApi.reducer,
            [crashReportApi.reducerPath]: crashReportApi.reducer,
        },
        devTools: {
            maxAge: ifBuiltForDevelopment(100),
            serialize: ifBuiltForDevelopment(true),
        },
        middleware: getDefaultMiddleware =>
            getDefaultMiddleware({
                serializableCheck: false,
            }).concat(memfaultApi.middleware, crashReportApi.middleware),
    });

export const store = createStore();

export type RootState = ReturnType<typeof store.getState>;
export type AppDispatch = typeof store.dispatch;
export type AppThunk<ReturnType = void> = ThunkAction<
    ReturnType,
    RootState,
    unknown,
    AnyAction
>;

export const useAppDispatch: () => AppDispatch = useDispatch;
export const useAppSelector: TypedUseSelectorHook<RootState> = useSelector;
