/*
 * Copyright (c) 2026 Nordic Semiconductor ASA
 *
 * SPDX-License-Identifier: LicenseRef-Nordic-4-Clause
 */

import { getModule } from '@nordicsemiconductor/pc-nrfconnect-shared/nrfutil';
import path from 'node:path';
import semver from 'semver';

import { type AppThunk } from '../../../app/store';
import sendATCommands from '../../../common/sendATCommands';
import { runNextProgrammingAction } from '../../../common/steps/Program/actionVariants/actionList';
import {
    addNote,
    setError,
    setProgrammingProgress,
    showConfirmDialog,
    skipProgrammingAction,
} from '../../../common/steps/Program/programSlice';
import { getFirmwareFolder } from '../../device/deviceGuides';
import { type DeviceWithSerialnumber } from '../../device/deviceLib';

const MINIMUM_VERSION_TO_UPDATE = '1.4.0';

export const communicationError = () =>
    setError({
        icon: 'mdi-flash-alert-outline',
        text: 'Failed to communicate with the device',
    });

export const confirmUpdate = () =>
    showConfirmDialog(
        'Downgrading is not possible after programming the modem firmware. Do you want to continue?',
    );

export const upToDateNote = (version: string) =>
    addNote({
        title: 'Correct Firmware Version',
        content: `Device is up-to-date with the modem firmware version ${version}`,
    });

export const readModemVersion = async (
    device: DeviceWithSerialnumber,
    vComIndex: number,
    mode: 'SHELL' | 'LINE',
) => {
    const port = device.serialPorts?.[vComIndex]?.comName;
    if (!port) return undefined;

    try {
        const [version] = await sendATCommands(
            [
                {
                    command: 'AT+CGMR',
                    responseRegex: '.*(\\d+\\.\\d+\\.\\d+).*',
                },
            ],
            port,
            mode,
        );
        return version;
    } catch {
        return undefined;
    }
};

export const program93ModemFirmware =
    (file: string, vComIndex: number) =>
    (device: DeviceWithSerialnumber): AppThunk<Promise<void>> =>
    async dispatch => {
        try {
            const port = device.serialPorts?.[vComIndex]?.comName;
            if (!port)
                throw new Error(
                    'Failed to program nRF93 modem firmware: invalid serial port',
                );

            const box = await getModule('93-series');
            const args: string[] = [
                '--serial-port',
                port,
                '--firmware',
                path.join(getFirmwareFolder(), file),
            ];

            await box.spawnNrfutilSubcommand(
                'modem-firmware-upgrade',
                args,
                ({ totalProgressPercentage: progress }) =>
                    dispatch(setProgrammingProgress(progress * 0.9 + 10)),
                undefined,
                undefined,
            );

            dispatch(runNextProgrammingAction(device));
        } catch (e) {
            dispatch(
                setError({
                    icon: 'mdi-flash-alert-outline',
                    text: 'Failed to program the modem firmware',
                }),
            );
            throw e;
        }
    };

export const onCancel = (): AppThunk => dispatch => {
    dispatch(skipProgrammingAction());
};

export const checkModemFirmwareVersion =
    (version: string, vComIndex: number, mode: 'SHELL' | 'LINE') =>
    (device: DeviceWithSerialnumber): AppThunk =>
    dispatch => {
        const port = device.serialPorts?.[vComIndex].comName;
        if (!port) {
            dispatch(communicationError());
            return;
        }

        dispatch(setProgrammingProgress(10));

        const runAfterDelay = async () => {
            const currentVersion = await readModemVersion(
                device,
                vComIndex,
                mode,
            );

            if (currentVersion) {
                if (semver.compare(currentVersion, version) >= 0) {
                    dispatch(skipProgrammingAction());
                    dispatch(upToDateNote(currentVersion));
                    dispatch(runNextProgrammingAction(device));
                } else if (
                    semver.compare(currentVersion, MINIMUM_VERSION_TO_UPDATE) <=
                    0
                )
                    dispatch(
                        setError({
                            icon: 'mdi-flash-alert-outline',
                            text: `The modem firmware is older than v${MINIMUM_VERSION_TO_UPDATE} and cannot be updated.`,
                        }),
                    );
                else dispatch(confirmUpdate());
            } else {
                dispatch(communicationError());
            }
        };

        setTimeout(() => runAfterDelay(), 3000);
    };
