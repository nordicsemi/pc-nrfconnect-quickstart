/*
 * Copyright (c) 2026 Nordic Semiconductor ASA
 *
 * SPDX-License-Identifier: LicenseRef-Nordic-4-Clause
 */

import React from 'react';

import { useAppDispatch } from '../../../../app/store';
import { Back } from '../../../../common/Back';
import Main from '../../../../common/Main';
import { Next, Skip } from '../../../../common/Next';
import { nextSubStep, prevSubStep } from './cloudEvaluateSlice';

export default ({
    disabled,
    onRetry,
    showSkip = !!onRetry,
}: {
    disabled?: boolean;
    /** Shows Retry instead of Continue */
    onRetry?: () => void;
    showSkip?: boolean;
}) => {
    const dispatch = useAppDispatch();
    const next = () => dispatch(nextSubStep());

    return (
        <Main.Footer>
            <Back onClick={() => dispatch(prevSubStep())} />
            {showSkip && <Skip onClick={next} />}
            {onRetry ? (
                <Next label="Retry" onClick={onRetry} />
            ) : (
                <Next disabled={disabled} onClick={next} />
            )}
        </Main.Footer>
    );
};
