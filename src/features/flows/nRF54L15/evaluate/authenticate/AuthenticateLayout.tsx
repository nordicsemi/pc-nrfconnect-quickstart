/*
 * Copyright (c) 2026 Nordic Semiconductor ASA
 *
 * SPDX-License-Identifier: LicenseRef-Nordic-4-Clause
 */

import React, { type ReactNode } from 'react';

import Main from '../../../../../common/Main';

export default ({
    account,
    children,
    footer,
    noScrollBar,
}: {
    /** The signed in user, if there is one */
    account?: ReactNode;
    children?: ReactNode;
    footer: ReactNode;
    noScrollBar?: boolean;
}) => (
    <Main className="tw-min-h-0 tw-flex-1">
        <Main.Content
            heading="Register your device"
            fillHeight
            noScrollBar={noScrollBar}
        >
            <div className="tw-flex tw-flex-col tw-gap-5">
                <div className="tw-flex tw-flex-col tw-gap-2">
                    <p>
                        Connect your device to the cloud to capture crashes,
                        push OTA updates, and debug remotely.
                    </p>
                    <ol className="tw-list-inside tw-list-disc">
                        <li>Over-the-air firmware updates</li>
                        <li>Remote crash analysis and debugging</li>
                        <li>
                            Access to DevZone, technical documentation, and
                            learning resources
                        </li>
                    </ol>
                </div>

                {account ? (
                    <div className="tw-flex tw-flex-col tw-gap-5 tw-border-t tw-border-gray-200 tw-pt-5">
                        {account}
                        {children}
                    </div>
                ) : (
                    children
                )}
            </div>
        </Main.Content>
        {footer}
    </Main>
);
