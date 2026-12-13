// SPDX-License-Identifier: MIT
// Copyright 2026 Nicolas Moreno
import { Command } from 'commander';
import { registerApprovalRequestCommands } from '../src/commands/approval-requests';

const mockListPending = jest.fn().mockResolvedValue({ success: true, data: { count: 0, approval_requests: [] } });
const mockResolve = jest.fn().mockResolvedValue({ success: true, data: {} });
const mockApprovalRequests = {
    listPendingApprovalRequests: mockListPending,
    resolveApprovalRequest: mockResolve,
};

jest.mock('../src/client', () => ({
    createClient: jest.fn(() => ({
        runtime: {
            approvalRequests: {
                list: jest.fn(),
                listPending: mockListPending,
                get: jest.fn(),
                create: jest.fn(),
                resolve: mockResolve,
            },
        },
    })),
}));

jest.mock('../src/printers/output', () => ({
    printOutput: jest.fn(),
}));

describe('approval-requests command', () => {
    let errorSpy: jest.SpyInstance;

    beforeEach(() => {
        jest.clearAllMocks();
        process.exitCode = undefined;
        errorSpy = jest.spyOn(console, 'error').mockImplementation(() => undefined);
    });

    afterEach(() => {
        errorSpy.mockRestore();
        process.exitCode = undefined;
    });

    it('pending forwards role filter', async () => {
        const program = new Command();
        registerApprovalRequestCommands(program);

        await program.parseAsync(['approval-requests', 'pending', '--role', 'manager'], { from: 'user' });

        expect(mockApprovalRequests.listPendingApprovalRequests).toHaveBeenCalledWith(expect.objectContaining({ roles: ['manager'] }));
    });

    it('approve passes ID and notes', async () => {
        const program = new Command();
        registerApprovalRequestCommands(program);

        await program.parseAsync(
            ['approval-requests', 'approve', 'apr-001', '--notes', 'looks good'],
            { from: 'user' },
        );

        expect(mockApprovalRequests.resolveApprovalRequest).toHaveBeenCalledWith(
            'apr-001',
            // `status`, not `decision` — only `status` resolves the request; a body without it
            // leaves the request pending.
            expect.objectContaining({ status: 'approved', decision_notes: 'looks good' }),
        );
    });

    it('reject passes ID', async () => {
        const program = new Command();
        registerApprovalRequestCommands(program);

        await program.parseAsync(['approval-requests', 'reject', 'apr-002'], { from: 'user' });

        expect(mockApprovalRequests.resolveApprovalRequest).toHaveBeenCalledWith(
            'apr-002',
            expect.objectContaining({ status: 'rejected' }),
        );
    });

});
