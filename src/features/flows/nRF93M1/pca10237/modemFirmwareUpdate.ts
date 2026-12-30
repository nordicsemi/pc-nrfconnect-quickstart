/*
 * Copyright (c) 2026 Nordic Semiconductor ASA
 *
 * SPDX-License-Identifier: LicenseRef-Nordic-4-Clause
 */

import semver from 'semver';

import { type AppThunk } from '../../../../app/store';
import { runNextProgrammingAction } from '../../../../common/steps/Program/actionVariants/actionList';
import {
    addNote,
    setProgrammingProgress,
    skipProgrammingAction,
} from '../../../../common/steps/Program/programSlice';
import { type DeviceWithSerialnumber } from '../../../device/deviceLib';
import {
    communicationError,
    confirmUpdate,
    program93ModemFirmware,
    readModemVersion,
    upToDateNote,
} from '../93ModemFirmwareUpgrade';

const MODEM_VCOM_INDEX = 1;
const LATEST_VERSION = '2.1.0';

// TODO: Confirm that nrfutil 93-series 0.1.2 (pinned in package.json) can update this modem to 2.1.0.
const deltas: Partial<Record<string, string>> = {
    '2.0.0': 'mfw_nrf93m1_update_from_2.0.0_to_2.1.0.bin',
    '2.0.1': 'mfw_nrf93m1_update_from_2.0.1_to_2.1.0.bin',
};

export const checkModemFirmware =
    (device: DeviceWithSerialnumber): AppThunk<Promise<void>> =>
    async dispatch => {
        dispatch(setProgrammingProgress(10));

        const version = await readModemVersion(
            device,
            MODEM_VCOM_INDEX,
            'LINE',
        );
        if (!version) {
            dispatch(communicationError());
            return;
        }

        if (deltas[version]) {
            dispatch(confirmUpdate());
            return;
        }

        if (semver.gte(version, LATEST_VERSION)) {
            dispatch(setProgrammingProgress(100));
            dispatch(upToDateNote(version));
        } else {
            dispatch(skipProgrammingAction());
            dispatch(
                addNote({
                    title: 'Modem firmware not updated',
                    content: `No modem firmware update found for your current version ${version}`,
                }),
            );
        }

        dispatch(runNextProgrammingAction(device));
    };

export const updateModemFirmware =
    (device: DeviceWithSerialnumber): AppThunk<Promise<void>> =>
    async dispatch => {
        // read the version again to pick the delta
        const version = await readModemVersion(
            device,
            MODEM_VCOM_INDEX,
            'LINE',
        );

        const file = version && deltas[version];

        if (!file) {
            dispatch(communicationError());
            return;
        }

        await dispatch(program93ModemFirmware(file, MODEM_VCOM_INDEX)(device));
    };
