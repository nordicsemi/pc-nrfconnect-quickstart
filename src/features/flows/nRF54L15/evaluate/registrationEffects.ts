/*
 * Copyright (c) 2026 Nordic Semiconductor ASA
 *
 * SPDX-License-Identifier: LicenseRef-Nordic-4-Clause
 */

import {
    getPersistedNickname,
    logger,
} from '@nordicsemiconductor/pc-nrfconnect-shared';
import describeError from '@nordicsemiconductor/pc-nrfconnect-shared/src/logging/describeError';
import fs from 'node:fs';
import path from 'node:path';

import { type AppThunk } from '../../../../app/store';
import { getFirmwareFolder } from '../../../device/deviceGuides';
import { reset } from '../../../device/deviceLib';
import {
    getChoice,
    getSelectedDeviceUnsafely,
} from '../../../device/deviceSlice';
import { memfaultApi } from '../../../memfault/memfaultApi';
import {
    getDeviceInfo,
    getMemfault,
    setRegistration,
} from './cloudEvaluateSlice';
import { setDeviceProjectKey } from './device';
import { reportEvaluateError } from './reportError';

const HARDWARE_VERSION_FALLBACK = 'nrf54l15dk';

const { endpoints } = memfaultApi;

export const registerDevice =
    (vComIndex: number): AppThunk<Promise<void>> =>
    async (dispatch, getState) => {
        dispatch(
            setRegistration({
                status: 'loading',
                stage: 'assign-project-key',
            }),
        );
        let phase = 'validate';
        try {
            const state = getState();
            const { selectedOrgSlug, selectedProjectSlug } = getMemfault(state);
            const deviceInfo = getDeviceInfo(state);
            const device = getSelectedDeviceUnsafely(state);
            const serialNumber = deviceInfo.serialNumber;

            if (!selectedOrgSlug || !selectedProjectSlug) {
                throw new Error('Missing authentication data');
            }
            if (deviceInfo.status !== 'success' || !serialNumber) {
                throw new Error('Missing device serial number');
            }
            const project = {
                orgSlug: selectedOrgSlug,
                projectSlug: selectedProjectSlug,
            };

            phase = 'get-project-key';
            const projectKey = await dispatch(
                endpoints.getProjectKey.initiate(project),
            ).unwrap();

            phase = 'set-project-key';
            await setDeviceProjectKey(device, vComIndex, projectKey);

            phase = 'reset-device';
            dispatch(
                setRegistration({ status: 'loading', stage: 'reset-device' }),
            );
            await reset(device);

            phase = 'register';
            dispatch(
                setRegistration({
                    status: 'loading',
                    stage: 'register-device',
                }),
            );
            await dispatch(
                endpoints.registerDevice.initiate({
                    ...project,
                    deviceSerial: serialNumber,
                    hardwareVersion:
                        deviceInfo.hwVersion ?? HARDWARE_VERSION_FALLBACK,
                    nickname:
                        getPersistedNickname(device.serialNumber) || undefined,
                }),
            ).unwrap();

            phase = 'upload-symbols';
            const choice = getChoice(state);
            const firmware =
                choice?.type === 'jlink-batch'
                    ? choice.programmingOptions.firmwareList.find(
                          f => f.elfFile,
                      )
                    : undefined;
            if (firmware?.elfFile) {
                const elfPath = path.join(
                    getFirmwareFolder(),
                    firmware.elfFile,
                );
                const bytes = await fs.promises.readFile(elfPath);
                const { uploadUrl, uploadToken } = await dispatch(
                    endpoints.requestSymbolUploadUrl.initiate(project),
                ).unwrap();
                await dispatch(
                    endpoints.uploadSymbolBinary.initiate({ uploadUrl, bytes }),
                ).unwrap();
                await dispatch(
                    endpoints.finalizeSymbolFile.initiate({
                        ...project,
                        uploadToken,
                        softwareVersion: {
                            version: deviceInfo.swVersion,
                            softwareType: deviceInfo.swType,
                        },
                    }),
                ).unwrap();
            } else {
                logger.warn('No ELF configured for symbol upload; skipping.');
            }

            dispatch(setRegistration({ status: 'success', key: projectKey }));
        } catch (e) {
            reportEvaluateError('Device registration', e, phase);
            dispatch(
                setRegistration({ status: 'error', message: describeError(e) }),
            );
        }
    };
