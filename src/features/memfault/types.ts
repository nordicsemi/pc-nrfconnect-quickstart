/*
 * Copyright (c) 2026 Nordic Semiconductor ASA
 *
 * SPDX-License-Identifier: LicenseRef-Nordic-4-Clause
 */

import { type AnyAction, type ThunkAction } from '@reduxjs/toolkit';
import {
    type FetchArgs,
    type FetchBaseQueryError,
} from '@reduxjs/toolkit/query/react';

import { type RootState } from '../../app/store';

export interface ApiRequest extends FetchArgs {
    auth: 'none' | 'idToken' | 'memfaultToken';
}

export type Result<T = unknown> =
    | { data: T; error?: undefined }
    | { data?: undefined; error: FetchBaseQueryError };

export interface CrashFrame {
    index: number;
    function: string;
    file: string;
    lineno: number;
    address: string;
    module: string;
}

export interface CrashReport {
    reason: string;
    title: string;
    capturedDate: string;
    frames: CrashFrame[];
}

export interface Organization {
    id: number;
    name: string;
    slug: string;
}

export interface Project {
    id: number;
    name: string;
    slug: string;
}

export interface RegisterDeviceParams {
    deviceSerial: string;
    hardwareVersion: string;
    nickname?: string;
}

export interface SoftwareVersion {
    version?: string;
    softwareType?: string;
}

export interface SymbolUploadUrl {
    uploadUrl: string;
    uploadToken: string;
}

// eslint-disable-next-line @typescript-eslint/no-invalid-void-type -- This is how RTK Query declares endpoints without an argument
export type NoArgument = void;

export interface ProjectId {
    orgSlug: string;
    projectSlug: string;
}

export interface RawCrash {
    reason: string;
    title: string;
    captured_date: string;
    frames: CrashFrame[];
}

export interface CrashReportReply {
    status: 'waiting' | 'processing' | 'processed' | 'symbolicated';
    crash: RawCrash | null;
}

export interface CrashReportResult {
    status: CrashReportReply['status'];
    crash: CrashReport | null;
}

export interface Endpoint<Arg, Data> {
    initiate: (
        arg: Arg,
        options: { track: boolean },
    ) => ThunkAction<
        { unwrap: () => Promise<Data>; abort: () => void },
        RootState,
        unknown,
        AnyAction
    >;
}
