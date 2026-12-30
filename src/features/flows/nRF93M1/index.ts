/*
 * Copyright (c) 2026 Nordic Semiconductor ASA
 *
 * SPDX-License-Identifier: LicenseRef-Nordic-4-Clause
 */

import PCA10232 from './pca10232';
import PCA10237 from './pca10237';

export default {
    device: 'nRF93M1 DK',
    flowsByPca: { PCA10232, PCA10237 },
};
