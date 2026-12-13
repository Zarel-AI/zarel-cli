// SPDX-License-Identifier: MIT
// Copyright 2026 Nicolas Moreno
/** @type {import('ts-jest').JestConfigWithTsJest} */
module.exports = {
    preset: 'ts-jest',
    transformIgnorePatterns: ['/node_modules/(?!(?:commander|asn1js|pkijs|@peculiar/utils|bytestreamjs|@noble/hashes)/)'],
    testEnvironment: 'node',
    roots: ['<rootDir>/tests'],
    testMatch: ['**/*.test.ts'],
    moduleFileExtensions: ['ts', 'js', 'json'],
    // commander 15, and asn1js/pkijs 4 under the audit verifiers, ship ESM only; jest runs CommonJS.
    transform: {
        '^.+/node_modules/(commander|asn1js|pkijs|@peculiar/utils|bytestreamjs|@noble/hashes)/.+\\.m?js$': ['ts-jest', {
            tsconfig: { allowJs: true, esModuleInterop: true, module: 'commonjs', target: 'ES2022' },
            diagnostics: false,
        }],
        '^.+\\.ts$': ['ts-jest', {
            tsconfig: 'tsconfig.json',
            diagnostics: {
                ignoreDiagnostics: [2589, 2344],
            },
        }],
    },
};
