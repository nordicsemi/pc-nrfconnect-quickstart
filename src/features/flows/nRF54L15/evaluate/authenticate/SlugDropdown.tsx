/*
 * Copyright (c) 2026 Nordic Semiconductor ASA
 *
 * SPDX-License-Identifier: LicenseRef-Nordic-4-Clause
 */

import React, { useEffect } from 'react';
import { Dropdown } from '@nordicsemiconductor/pc-nrfconnect-shared';
import { type PayloadAction } from '@reduxjs/toolkit';

import { useAppDispatch } from '../../../../../app/store';
import { type Organization, type Project } from '../../../../memfault/types';

export default ({
    label,
    entries,
    selectedSlug,
    select,
}: {
    label: string;
    entries?: (Organization | Project)[];
    selectedSlug?: string;
    select: (slug: string) => PayloadAction<string>;
}) => {
    const dispatch = useAppDispatch();

    const items = (entries ?? []).map(({ name, slug }) => ({
        label: name,
        value: slug,
    }));
    const selectedItem = items.find(({ value }) => value === selectedSlug);

    // Select the first entry, if nothing which exists is selected
    const defaultSlug = selectedItem ? undefined : items[0]?.value;
    useEffect(() => {
        if (defaultSlug) dispatch(select(defaultSlug));
    }, [dispatch, select, defaultSlug]);

    return (
        <Dropdown
            label={label}
            items={items}
            onSelect={({ value }) => dispatch(select(value))}
            numItemsBeforeScroll={4}
            selectedItem={selectedItem ?? { label: '', value: '' }}
            size="sm"
        />
    );
};
