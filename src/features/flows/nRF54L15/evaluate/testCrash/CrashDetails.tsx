/*
 * Copyright (c) 2026 Nordic Semiconductor ASA
 *
 * SPDX-License-Identifier: LicenseRef-Nordic-4-Clause
 */

import React from 'react';

import { type CrashReport } from '../../../../memfault/types';

export default ({ crashReport }: { crashReport: CrashReport }) => (
    <div className="tw-flex tw-flex-col tw-gap-2">
        <div className="tw-text-green-500">
            Information about your crash reached the cloud.
        </div>
        <div className="tw-flex tw-flex-col tw-border tw-border-gray-200">
            <div className="tw-border-b tw-border-gray-200 tw-bg-gray-50 tw-p-2">
                <b>{crashReport.reason}</b> — {crashReport.title}
            </div>
            <div className="tw-p-2 tw-ps-5">
                <ul className="tw-flex tw-flex-col tw-gap-1 tw-text-sm">
                    {crashReport.frames.map(f => (
                        <li key={f.index} className="tw-text-xs">
                            #{f.index}&emsp;{f.function} ({f.file}:{f.lineno})
                        </li>
                    ))}
                </ul>
            </div>
            <div className="tw-border-t tw-border-gray-200 tw-p-2 tw-text-xs tw-text-gray-500">
                Captured at:{' '}
                {new Date(crashReport.capturedDate).toLocaleString('en-US')}
            </div>
        </div>
    </div>
);
